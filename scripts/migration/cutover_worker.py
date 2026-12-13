"""Publish a single Worker version without changing its routes or triggers."""
from secrets import token_hex
from uuid import UUID

from common import Problem, require


SCRIPT = "/workers/scripts/matcha-log-production"


def version_id(value):
    try:
        return str(UUID(value))
    except (TypeError, ValueError, AttributeError) as error:
        raise Problem("Cloudflare did not return a valid Worker version ID.") from error


def sole_version(api):
    deployments = api(SCRIPT + "/deployments")["deployments"]
    require(bool(deployments), "The production Worker has no current deployment.")
    versions = deployments[0]["versions"]
    require(len(versions) == 1 and versions[0]["percentage"] == 100,
            "Production must have one active Worker version receiving all traffic.")
    return version_id(versions[0]["version_id"])


def deploy_version(api, invoke, config, state, save, phase):
    require(phase in ("live", "hold"), "Unknown Worker publication phase.")
    key = phase + "_worker"
    if key not in state:
        save(**{key: {"previous": sole_version(api), "tag": "matcha-" + phase + "-" + token_hex(10)}})
    operation = state[key]

    def tagged_versions():
        response = api(SCRIPT + "/versions?deployable=true")
        return [version_id(item["id"]) for item in response["items"]
                if (item.get("annotations") or {}).get("workers/tag") == operation["tag"]]

    if "new" not in operation:
        require(sole_version(api) == operation["previous"], "The active production version changed before upload.")
        matches = tagged_versions()
        if not matches:
            args = ["versions", "upload", "--config", str(config), "--tag", operation["tag"]]
            if phase == "hold":
                args.extend(["--var", "CUTOVER_STATE:hold"])
            invoke(args)
            matches = tagged_versions()
        require(len(matches) == 1, "Could not identify a single uploaded version for this publication.")
        operation = {**operation, "new": matches[0]}
        save(**{key: operation})
    current = sole_version(api)
    if current != operation["new"]:
        require(current == operation["previous"], "The active production version changed before activation.")
        invoke(["versions", "deploy", operation["new"] + "@100%", "--yes", "--config", str(config)])
    require(sole_version(api) == operation["new"], "Cloudflare did not confirm the selected version at 100 percent.")
    return operation["new"]
