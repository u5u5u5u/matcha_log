// Only the in-memory D1 created by this script is addressed. No credentials or network services are needed.
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { count, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { getPlatformProxy, unstable_splitSqlQuery } from "wrangler";
import { postReadQuery } from "../src/lib/data/posts";
import { containsSearchTerm } from "../src/lib/data/search";
import * as schema from "../src/lib/db/schema";
import { awardUserTitles } from "../src/lib/titleUtils";

const sequence = (n: number) => `WITH RECURSIVE seq(i) AS (VALUES(1) UNION ALL SELECT i+1 FROM seq WHERE i<${n})`;
const seed = [
  `${sequence(10)} INSERT INTO users(id,email,name) SELECT 'u'||i,'user'||i||'@example.test','User '||i FROM seq`,
  `${sequence(10)} INSERT INTO shops(id,name,name_search) SELECT 's'||i,'Shop '||i,'shop '||i FROM seq`,
  `${sequence(1000)} INSERT INTO posts(id,title,title_search,category,bitterness,richness,sweetness,user_id,shop_id,created_at)
    SELECT 'p'||i, CASE WHEN i%100=0 THEN 'Matcha Café' ELSE 'Tea '||i END,
    CASE WHEN i%100=0 THEN 'matcha café' ELSE 'tea '||i END, 'DRINK',3,4,5,'u'||(i%10+1),'s'||(i%10+1),
    strftime('%Y-%m-%dT%H:%M:%f000Z','2020-01-01','+'||i||' seconds') FROM seq`,
  `${sequence(1000)} INSERT INTO images(id,post_id,url)
    SELECT 'i'||i,'p'||i,'/media/imported/'||printf('%064x', i)||'.png' FROM seq`,
  `${sequence(100)} INSERT INTO likes(id,post_id,user_id) SELECT 'l'||i,'p'||(i*10),'u2' FROM seq`,
  `INSERT INTO titles(name,type,condition) VALUES ('10 posts','POST_COUNT','{"minPosts":10}'),
    ('120 bitter','TASTE_BITTER','{"minTotal":120}'),('300 posts','POST_COUNT','{"minPosts":300}')`,
];

async function benchmark() {
  const folder = await mkdtemp(join(tmpdir(), "matcha-query-bench-"));
  const configPath = join(folder, "wrangler.json");
  await writeFile(configPath, JSON.stringify({
    name: "matcha-query-benchmark", compatibility_date: "2026-11-01",
    d1_databases: [{ binding: "DB", database_name: "fixture", database_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" }],
  }));
  try {
    const proxy = await getPlatformProxy<{ DB: D1Database }>({ configPath, persist: false });
    try {
      const d1 = proxy.env.DB;
      for (const filename of (await readdir("migrations")).filter(name => name.endsWith(".sql")).sort()) {
        await d1.batch(unstable_splitSqlQuery(await readFile(join("migrations", filename), "utf8")).map(q => d1.prepare(q)));
      }
      for (const statement of seed) await d1.prepare(statement).run();
      const db = drizzle(d1, { schema });
      const { likes, posts } = schema;
      const titles = awardUserTitles(db, "u1");
      await titles; // Time repeated evaluation of existing awards, not first-time title grants.
      const scenarios = {
        feed: [postReadQuery(db, { take: 10, viewerId: "u2" })],
        profile: [postReadQuery(db, { where: eq(posts.userId, "u1") })],
        likeCount: [db.select({ value: count() }).from(likes).where(eq(likes.postId, "p1000"))],
        search: [postReadQuery(db, { where: containsSearchTerm(posts.titleSearch, "CAFÉ"), take: 20 })],
        awards: [titles],
      };
      for (const [name, queries] of Object.entries(scenarios)) {
        const statements = queries.map(query => query.toSQL());
        const prepare = (prefix: string) => statements.map(({ sql, params }) => d1.prepare(prefix + sql).bind(...params));
        const explain = await d1.batch<{ detail: string }>(prepare("EXPLAIN QUERY PLAN "));
        const prepared = prepare("");
        await d1.batch(prepared);
        const elapsed = [];
        let reads: number[] = [], writes: number[] = [], rows: number[] = [];
        let sqlTime: number[] = [];
        for (let i = 0; i < 21; i++) {
          const start = performance.now();
          const result = await d1.batch(prepared);
          elapsed.push(performance.now() - start);
          reads = result.map(r => r.meta.rows_read);
          writes = result.map(r => r.meta.rows_written);
          rows = result.map(r => r.results.length);
          sqlTime.push(result.reduce((a, r) => a + r.meta.duration, 0));
        }
        elapsed.sort((a,b) => a-b);
        sqlTime = sqlTime.sort((a,b) => a-b);
        console.log(JSON.stringify({ name, reads, writes, rows, sqlMedianMs: sqlTime[10],
          localMedianMs: +elapsed[10].toFixed(3), localP95Ms: +elapsed[19].toFixed(3),
          explain: explain.map(row => row.results.map(r => r.detail)) }));
      }
    } finally {
      await proxy.dispose();
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

benchmark().catch(error => { console.error(error); process.exitCode = 1; });
