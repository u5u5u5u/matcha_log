-- Optional fresh local database seed. Importing existing records must preserve their title IDs.
INSERT INTO titles(name,description,type,condition,rarity) VALUES
  ('抹茶ビギナー', '初めての投稿をお疲れ様！', 'POST_COUNT', '{"minPosts":1}', 'COMMON'),
  ('茶葉鑑定士', '10回の投稿を達成しました', 'POST_COUNT', '{"minPosts":10}', 'COMMON'),
  ('抹茶博士', '50回の投稿を達成しました', 'POST_COUNT', '{"minPosts":50}', 'COMMON'),
  ('ティーマイスター', '100回の投稿を達成しました', 'POST_COUNT', '{"minPosts":100}', 'COMMON'),
  ('抹茶の匠', '200回の投稿を達成しました', 'POST_COUNT', '{"minPosts":200}', 'COMMON'),
  ('ゴッド・オブ・マッチャ', '500回の投稿を達成しました', 'POST_COUNT', '{"minPosts":500}', 'COMMON'),
  ('苦味チャレンジャー', '苦味合計50を達成しました', 'TASTE_BITTER', '{"minTotal":50}', 'COMMON'),
  ('苦味鑑定士', '苦味合計150を達成しました', 'TASTE_BITTER', '{"minTotal":150}', 'COMMON'),
  ('苦味コレクター', '苦味合計300を達成しました', 'TASTE_BITTER', '{"minTotal":300}', 'COMMON'),
  ('The Bitterness Taster', '苦味合計500を達成しました', 'TASTE_BITTER', '{"minTotal":500}', 'COMMON'),
  ('ゴッド・オブ・ビター', '苦味合計1000を達成しました', 'TASTE_BITTER', '{"minTotal":1000}', 'COMMON'),
  ('コクの探求者', '濃さ合計50を達成しました', 'TASTE_RICH', '{"minTotal":50}', 'COMMON'),
  ('濃厚鑑定士', '濃さ合計150を達成しました', 'TASTE_RICH', '{"minTotal":150}', 'COMMON'),
  ('濃厚コレクター', '濃さ合計300を達成しました', 'TASTE_RICH', '{"minTotal":300}', 'COMMON'),
  ('The Richness Taster', '濃さ合計500を達成しました', 'TASTE_RICH', '{"minTotal":500}', 'COMMON'),
  ('ゴッド・オブ・リッチ', '濃さ合計1000を達成しました', 'TASTE_RICH', '{"minTotal":1000}', 'COMMON'),
  ('シュガーラバー', '甘さ合計50を達成しました', 'TASTE_SWEET', '{"minTotal":50}', 'COMMON'),
  ('甘味鑑定士', '甘さ合計150を達成しました', 'TASTE_SWEET', '{"minTotal":150}', 'COMMON'),
  ('甘味コレクター', '甘さ合計300を達成しました', 'TASTE_SWEET', '{"minTotal":300}', 'COMMON'),
  ('The Sweetness Taster', '甘さ合計500を達成しました', 'TASTE_SWEET', '{"minTotal":500}', 'COMMON'),
  ('ゴッド・オブ・スイーツ', '甘さ合計1000を達成しました', 'TASTE_SWEET', '{"minTotal":1000}', 'COMMON')
ON CONFLICT(name) DO NOTHING;
