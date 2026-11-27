"""Export an immutable source snapshot, dry-run, then apply/verify one isolated target."""
import argparse
import json
import os
import sys

from common import Problem, Vault, digest, encode
from source import export
from target import Local, Remote, ProductionRemote, apply, rehearse, verify
from production import check_source, operate
from transform import plan


def commands():
    parser = argparse.ArgumentParser(description=__doc__)
    cmds = parser.add_subparsers(dest='action', required=True)
    exp = cmds.add_parser('export')
    exp.add_argument('--source', choices=['prisma','supabase'], required=True)
    exp.add_argument('--include-blob',action='store_true',help='also inventory the configured Vercel store for a Supabase export')
    exp.add_argument('--vault', required=True)
    for action in ('dry-run','preflight','apply','verify','seal'):
        cmd = cmds.add_parser(action)
        cmd.add_argument('--vault',required=True)
        if action != 'dry-run':
            group = cmd.add_mutually_exclusive_group(required=True)
            if action in ('apply','verify'):
                group.add_argument('--local', metavar='PRIVATE_DIRECTORY')
                group.add_argument('--remote-staging',action='store_true')
            group.add_argument('--remote-production',action='store_true')
    return parser.parse_args()


def main():
    os.umask(0o077)
    args = commands()
    vault = Vault.from_env(args.vault, create=args.action=='export')
    if args.action == 'export':
        print(json.dumps(export(vault,args.source, args.source=='prisma' or args.include_blob)))
        return 0
    snap = vault.read_json('manifest.enc')
    rows, copies, stats = plan(snap,vault)
    rehearse(rows)
    if args.action == 'dry-run':
        print(json.dumps({'source_preflight':'PASS','source':snap['mode'],'tables':{t:len(r) for t,r in rows.items()},
                          'media_and_auth':stats,'remote_integrity':'NOT VERIFIED'}))
        return 0
    if args.remote_production:
        check_source(snap)
        target = ProductionRemote()
        report = operate(args.action,vault,target,rows,copies,digest(encode(snap)))
        mode = 'remote production'
        name = 'report-production-'+args.action+'-'+digest(target.identifier.encode())+'.enc'
    else:
        target = Local(args.local,args.action=='apply') if args.local else Remote()
        report = apply(vault,target,rows,copies,digest(encode(snap))) if args.action=='apply' else verify(target,rows,copies)
        mode = 'local rehearsal' if args.local else 'remote staging'
        name = 'report-'+digest(target.identifier.encode())+'.enc'
    report.update({'mode':mode,'action':args.action,'source':snap['mode'],'media_and_auth':stats})
    vault.write_json(name,report)
    print(json.dumps(report,indent=2))
    return int(report['status']!='PASS')


if __name__ == '__main__':
    try:
        sys.exit(main())
    except Problem as exc:
        print(f'FAIL: {exc}', file=sys.stderr)
        sys.exit(1)
    except Exception as exc:
        # Driver exceptions can include DSNs, statement parameter values or SQL records.
        print(f'FAIL: {type(exc).__name__}; sensitive diagnostic details suppressed',file=sys.stderr)
        sys.exit(1)
