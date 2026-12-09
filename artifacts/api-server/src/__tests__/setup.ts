import { tmpdir } from "os";
import { join } from "path";

// Each test worker gets its own SQLite file, so tests never touch ./data.
process.env.DB_PATH = join(
  tmpdir(),
  `nexus-test-${process.pid}-${Date.now()}.db`
);
process.env.REQUIRE_AUTH = "false";
