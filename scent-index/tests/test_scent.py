import json
import os
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from agent import Provider, ProviderError, interpret, use_agent
from evaluate import compare
from scent import Catalogue, MODES, combine_intent, normalize, ranking_signals, recommend, rule_intent
from server import ScentServer


CATALOGUE = Catalogue()


class ReplyHandler(BaseHTTPRequestHandler):
    def do_POST(self):
        state = self.server
        state.received.append(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
        if self.headers.get("Authorization") != "Bearer mock-test-only":
            self.send_error(401)
            return
        if self.path != "/v1/chat/completions":
            self.send_error(404)
            return
        reply = state.replies.pop(0)
        data = json.dumps({"choices": [{"message": reply}]}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *args):
        pass


def tool(name, arguments, identity):
    return {"role": "assistant", "content": None, "tool_calls": [{
        "id": identity, "type": "function", "function": {
            "name": name, "arguments": json.dumps(arguments, ensure_ascii=False)
        }
    }]}


class CatalogueTests(unittest.TestCase):
    def test_counts(self):
        self.assertEqual((len(CATALOGUE.materials), len(CATALOGUE.notes), len(CATALOGUE.blends)), (420, 156, 28))
        self.assertEqual(len(CATALOGUE.families), 14)

    def test_search_both_layers(self):
        self.assertEqual(CATALOGUE.search("雪松")["notes"][0]["id"], "cedar")
        self.assertTrue(CATALOGUE.search("bergamot")["materials"])

    def test_paged_chinese_and_original_sources(self):
        first = CATALOGUE.search(family="柑橘", source="notes", limit=12)
        second = CATALOGUE.search(family="柑橘", source="notes", limit=12, offset=12)
        self.assertEqual(first["count"], 13)
        self.assertEqual(len(first["notes"]), 12)
        self.assertEqual(len(second["notes"]), 1)
        self.assertNotIn(second["notes"][0]["id"], [note["id"] for note in first["notes"]])
        source = CATALOGUE.search(source="materials", limit=12)
        self.assertEqual(source["count"], 420)
        self.assertEqual(len(source["materials"]), 12)
        self.assertTrue(CATALOGUE.search("佛手柑", source="materials")["materials"])

    def test_no_positive_preference_keeps_ranking_in_all_modes(self):
        intent = normalize({"scene": "客厅", "avoid_notes": ["vanilla"]}, CATALOGUE)
        signals = ranking_signals(CATALOGUE, intent)
        self.assertFalse(signals["explicit_preferences"])
        self.assertTrue(signals["excluded"])
        self.assertEqual(signals["affect_state"], "not_selected")
        baseline = recommend(CATALOGUE, intent, "scene")
        for mode in ("preference", "context"):
            self.assertEqual(recommend(CATALOGUE, intent, mode), baseline)

    def test_signals_describe_conflict_and_unavailable_notes(self):
        intent = normalize({"affect": "疲惫", "goal": "深沉木香", "like_notes": ["pink_pepper"]}, CATALOGUE)
        signals = ranking_signals(CATALOGUE, intent)
        self.assertEqual(signals["affect_state"], "conflicting_goal")
        self.assertEqual(signals["unavailable_notes"], ["粉红胡椒"])

    def test_scope_and_affect(self):
        intent = rule_intent("朋友今天很紧张，我在书房，不焦虑，只想要淡淡的茶香。", CATALOGUE)
        self.assertEqual(intent["scene"], "书房")
        self.assertEqual(intent["affect"], "")
        self.assertEqual(intent["intensity"], "柔和")
        self.assertIn("茶香", intent["like_families"])

    def test_explicit_target_does_not_become_emotion(self):
        intent = rule_intent("我有点累，但想要专注，卧室不要花香。", CATALOGUE)
        self.assertEqual((intent["affect"], intent["goal"]), ("疲惫", "专注清醒"))
        self.assertIn("花香", intent["avoid_families"])

    def test_hard_exclusion_all_modes(self):
        for mode in MODES:
            rows = recommend(CATALOGUE, {"avoid_families": ["木质"], "scene": "书房"}, mode, 28)
            self.assertTrue(rows)
            self.assertFalse(any("木质" in row["families"] for row in rows))

    def test_allow_combustion_requires_explicit_intent(self):
        avoid = rule_intent("不要烟和明火，即使接受蜡烛也不用。", CATALOGUE)
        self.assertFalse(avoid["allow_combustion"])
        self.assertEqual(recommend(CATALOGUE, {"forms": ["线香"]}), [])
        allow = rule_intent("客厅，可以点蜡烛，想要温暖一点。", CATALOGUE)
        self.assertTrue(allow["allow_combustion"])
        self.assertTrue(recommend(CATALOGUE, allow))

    def test_real_conflict_does_not_fallback(self):
        intent = {"forms": ["线香"], "avoid_forms": ["香薰蜡烛"], "allow_combustion": False}
        self.assertFalse(recommend(CATALOGUE, intent))

    def test_empty_and_malformed_fields(self):
        raw = {"scene": ["客厅"], "forms": [{"bad":"value"}], "avoid_families": ["无效"], "allow_combustion": "true"}
        result = normalize(raw, CATALOGUE)
        self.assertEqual(result["scene"], "")
        self.assertEqual(result["forms"], [])
        self.assertFalse(result["allow_combustion"])

    def test_rules_and_user_override_agent(self):
        rules = rule_intent("书房不要玫瑰。", CATALOGUE)
        intent = combine_intent({"like_notes": ["rose", "cedar"], "scene": "客厅"},
                                rules, {"scene": "卧室"}, CATALOGUE)
        self.assertEqual(intent["scene"], "卧室")
        self.assertEqual(intent["like_notes"], ["cedar"])
        self.assertEqual(intent["avoid_notes"], ["rose"])

    def test_benchmark_reproduction(self):
        cases = json.loads((Path(__file__).parents[1] / "data" / "pilot_cases.json").read_text(encoding="utf-8-sig"))
        report = compare(CATALOGUE, cases["cases"])
        self.assertEqual(report["cases"], 22)
        self.assertEqual(len(report["case_notes"]), 22)
        self.assertIn("forest", report["blend_names"])
        self.assertTrue(all(metric["conflicts"] == 0 for metric in report["metrics"].values()))
        self.assertTrue(all(metric["empty_matches"] == 1 for metric in report["metrics"].values()))


class AgentTests(unittest.TestCase):
    def setUp(self):
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), ReplyHandler)
        self.server.replies = []
        self.server.received = []
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.provider = Provider(f"http://127.0.0.1:{self.server.server_port}/v1", "mock-model", "mock-test-only")

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()

    def test_two_model_turns_feed_lookup_back_to_provider(self):
        self.server.replies = [
            tool("lookup_scent", {"query": "雪松"}, "scent-one"),
            tool("submit_intent", {"scene": "书房", "goal": "安静沉稳", "like_notes": ["cedar"]}, "intent-one"),
        ]
        result = interpret("喜欢雪松的书房", {}, True, CATALOGUE, self.provider)
        self.assertEqual(result["mode"], "agent")
        self.assertIn("cedar", result["intent"]["like_notes"])
        replay = self.server.received[1]["messages"][-1]
        self.assertEqual((replay["role"], replay["tool_call_id"]), ("tool", "scent-one"))
        self.assertEqual(json.loads(replay["content"])["matches"][0]["id"], "cedar")

    def test_no_live_calls_in_default_local_mode(self):
        self.assertEqual(interpret("书房", {}, False, CATALOGUE, self.provider)["mode"], "local")
        self.assertFalse(self.server.received)

    def test_three_round_budget_applies(self):
        self.server.replies = [tool("lookup_scent", {"query": "雪松"}, f"scent-{i}") for i in range(3)]
        with self.assertRaisesRegex(ProviderError, "上限"):
            use_agent("雪松", CATALOGUE, self.provider)
        self.assertEqual(len(self.server.received), 3)

    def test_unusable_response_falls_back(self):
        self.server.replies = [{"role": "assistant", "content": "not an intent"}]
        response = interpret("书房喜欢木香", {}, True, CATALOGUE, self.provider)
        self.assertEqual(response["mode"], "local")
        self.assertIn("本机规则", response["notice"])

    def test_provider_config_rejects_insecure_remote_url(self):
        with tempfile.TemporaryDirectory() as root, patch.dict(os.environ, {
                "LLM_BASE_URL":"http://example.com/v1","LLM_MODEL":"model","LLM_API_KEY":"mock"}):
            self.assertIsNone(Provider.read(Path(root)))


class SiteAPITests(unittest.TestCase):
    def setUp(self):
        self.server = ScentServer(("127.0.0.1", 0))
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.url = f"http://127.0.0.1:{self.server.server_port}"

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()

    def test_status_and_end_to_end(self):
        with urlopen(self.url + "/api/status", timeout=3) as response:
            self.assertEqual(json.load(response)["materials"], 420)
        request = Request(self.url + "/api/explore", data=json.dumps({"text": "书房想安静，喜欢雪松"}).encode(),
                          headers={"Content-Type":"application/json"})
        with urlopen(request, timeout=3) as reply:
            data = json.load(reply)
        request = Request(self.url + "/api/recommend", data=json.dumps({"intent": data["intent"]}).encode(),
                          headers={"Content-Type":"application/json"})
        with urlopen(request, timeout=3) as reply:
            results = json.load(reply)["results"]
        self.assertEqual(len(results), 3)
        self.assertTrue(any("cedar" in [note["id"] for note in row["notes"]] for row in results))

    def test_api_library_validates_pagination(self):
        with urlopen(self.url + "/api/library?source=materials&page=35", timeout=3) as response:
            data = json.load(response)
        self.assertEqual((data["page"], data["page_size"], data["count"]), (35, 12, 420))
        self.assertEqual(len(data["materials"]), 12)
        for query in ("source=invalid", "page=0", "page=not-a-number"):
            with self.assertRaises(HTTPError) as error:
                urlopen(self.url + "/api/library?" + query, timeout=3)
            self.assertEqual(error.exception.code, 400)

    def test_external_origin_rejected(self):
        req = Request(self.url + "/api/explore", data=b"{}", headers={
            "Content-Type": "application/json", "Origin": "https://foreign.example"
        })
        with self.assertRaises(HTTPError) as error:
            urlopen(req, timeout=3)
        self.assertEqual(error.exception.code, 403)

    def test_private_files_are_not_static(self):
        with self.assertRaises(HTTPError) as error:
            urlopen(self.url + "/.env.local", timeout=3)
        self.assertEqual(error.exception.code, 404)


if __name__ == "__main__":
    unittest.main()
