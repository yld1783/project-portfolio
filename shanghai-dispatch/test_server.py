from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from server import ActionError, Store, estimate, initial_state, transition


class OrderTest(unittest.TestCase):
    def test_merchant_delay_and_rider_delay_raise_forecast(self):
        start = initial_state()
        delayed, _ = transition(start, "merchant", "estimate", 20)
        self.assertGreater(estimate(delayed)["hi"], estimate(start)["hi"])
        ready, _ = transition(delayed, "merchant", "ready", None)
        arrived, _ = transition(ready, "rider", "arrive", None)
        picked, _ = transition(arrived, "rider", "pickup", None)
        accident, _ = transition(picked, "rider", "report", "road")
        congested, _ = transition(accident, "dispatch", "traffic", "heavy")
        self.assertGreater(estimate(congested)["hi"], estimate(accident)["hi"])
        self.assertEqual(congested["promised"], start["promised"])

    def test_illegal_state_and_role(self):
        start = initial_state()
        with self.assertRaises(ActionError):
            transition(start, "rider", "pickup", None)
        with self.assertRaises(ActionError):
            transition(start, "customer", "ready", None)
        with self.assertRaises(ActionError):
            transition(start, "rider", "report", "road")

    def test_transaction_duplicate_and_stale_version(self):
        with TemporaryDirectory() as folder:
            store = Store(Path(folder) / "test.sqlite")
            base = store.read()["state"]
            first = store.change("rider", "arrive", None, base["generation"], 0, "same-request-1")
            repeat = store.change("rider", "arrive", None, base["generation"], 0, "same-request-1")
            self.assertEqual(first, repeat)
            self.assertEqual(len(repeat["events"]), 1)
            with self.assertRaises(ActionError):
                store.change("merchant", "ready", None, base["generation"], 0, "stale-request-1")
            self.assertEqual(store.read(), repeat)


if __name__ == "__main__":
    unittest.main()
