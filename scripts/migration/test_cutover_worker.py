import unittest
from uuid import uuid4

from common import Problem
from cutover_worker import SCRIPT, deploy_version, sole_version


class WorkerVersionTest(unittest.TestCase):
    def setUp(self):
        self.previous, self.new = str(uuid4()), str(uuid4())
        self.active = self.previous
        self.versions = []
        self.state = {}
        self.calls = []

    def api(self, path):
        if path == SCRIPT + "/deployments":
            return {"deployments": [{"versions": [{"version_id": self.active, "percentage": 100}]}]}
        self.assertEqual(path, SCRIPT + "/versions?deployable=true")
        return {"items": self.versions}

    def invoke(self, args):
        self.calls.append(args)
        if args[:2] == ["versions", "upload"]:
            self.versions.append({"id": self.new, "annotations": {"workers/tag": args[args.index("--tag") + 1]}})
        else:
            self.assertEqual(args, ["versions", "deploy", self.new + "@100%", "--yes", "--config", "config"])
            self.active = self.new

    def publish(self, phase="live", invoke=None):
        return deploy_version(self.api, invoke or self.invoke, "config", self.state, self.state.update, phase)

    def test_interrupted_upload_and_deployment_resume(self):
        def lose_reply(args):
            self.invoke(args)
            raise TimeoutError()

        with self.assertRaises(TimeoutError):
            self.publish(invoke=lose_reply)
        with self.assertRaises(TimeoutError):
            self.publish(invoke=lose_reply)
        self.assertEqual(self.publish(), self.new)
        self.assertEqual(self.publish(), self.new)
        self.assertEqual(len(self.calls), 2)

    def test_foreign_deployment_blocks_activation(self):
        def publish_other(args):
            self.invoke(args)
            self.active = str(uuid4())

        with self.assertRaises(Problem):
            self.publish(invoke=publish_other)
        with self.assertRaises(Problem):
            self.publish()
        self.assertEqual(len(self.calls), 1)

    def test_requires_unique_tag(self):
        def duplicate(args):
            self.invoke(args)
            self.versions.append(self.versions[0])

        with self.assertRaises(Problem):
            self.publish(invoke=duplicate)
        self.assertEqual(len(self.calls), 1)

    def test_hold_uses_version_only(self):
        self.publish("hold")
        self.assertEqual(self.calls[0][-2:], ["--var", "CUTOVER_STATE:hold"])
        self.assertEqual([call[0] for call in self.calls], ["versions", "versions"])

    def test_split_or_invalid_version_fails(self):
        for versions in ([], [{"version_id": self.previous, "percentage": 75}],
                         [{"version_id": "invalid", "percentage": 100}]):
            with self.subTest(versions=versions), self.assertRaises(Problem):
                sole_version(lambda _: {"deployments": [{"versions": versions}]})
