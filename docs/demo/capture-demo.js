const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "../..");
const apiDir = path.join(__dirname, "api");
const imagesDir = path.join(__dirname, "images");
const videosDir = path.join(__dirname, "videos");
const composeArgs = ["compose", "-f", "docker-compose.yml", "-f", "docker-compose.local.yml"];

function readEnvFile() {
  const envPath = path.join(root, ".env");
  if (!fs.existsSync(envPath)) return {};
  return Object.fromEntries(
    fs.readFileSync(envPath, "utf8").split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#") && line.includes("="))
      .map((line) => {
        const separator = line.indexOf("=");
        return [line.slice(0, separator), line.slice(separator + 1)];
      }),
  );
}

const env = readEnvFile();
const dbUser = env.POSTGRES_USER || "aiops";
const dbName = env.POSTGRES_DB || "aiops";
const browserCandidates = [
  process.env.CHROME_PATH,
  env.CHROME_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
].filter(Boolean);
const executablePath = browserCandidates.find((candidate) => fs.existsSync(candidate));

for (const dir of [apiDir, imagesDir, videosDir]) {
  fs.mkdirSync(dir, { recursive: true });
}

const scenarios = {
  answered: "What is the refund window for monthly plans?",
  escalated: "Can SupportBrain connect to Salesforce?",
  off_topic: "What is the boiling point of mercury on Jupiter?",
};

function psql(sql) {
  const result = spawnSync(
    "docker",
    [...composeArgs, "exec", "-T", "postgres", "psql", "-U", dbUser, "-d", dbName, "-Atc", sql],
    { cwd: root, encoding: "utf8" },
  );
  if (result.status !== 0) {
    throw new Error(result.stderr || `psql failed with exit code ${result.status}`);
  }
  return result.stdout.trim();
}

async function postJson(url, payload) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw new Error(`${url} returned ${response.status}: ${await response.text()}`);
  }
  return response.json();
}

async function runScenario(id) {
  if (process.env.DEMO_REPLAY === "1") {
    return JSON.parse(fs.readFileSync(path.join(apiDir, `demo-${id}.json`), "utf8"));
  }
  const question = scenarios[id];
  const ticketsBefore = Number(psql("SELECT count(*) FROM app.tickets;"));
  const response = await postJson("http://localhost:5678/webhook/support", { query: question });
  await new Promise((resolve) => setTimeout(resolve, 800));

  const ticketsAfter = Number(psql("SELECT count(*) FROM app.tickets;"));
  const [executionId, executionStatus] = psql(
    "SELECT id || '|' || status FROM n8n.execution_entity ORDER BY id DESC LIMIT 1;",
  ).split("|");
  const executionData = psql(
    "SELECT data FROM n8n.execution_data ORDER BY ctid DESC LIMIT 1;",
  );
  const evidence = {
    execution_id: Number(executionId),
    execution_status: executionStatus,
    tickets_created: ticketsAfter - ticketsBefore,
    slack_delivered: id === "escalated" && executionData.includes('"ok":true'),
  };
  fs.writeFileSync(
    path.join(apiDir, `demo-${id}.json`),
    `${JSON.stringify({ question, response, evidence }, null, 2)}\n`,
  );
  return { question, response, evidence };
}

async function main() {
  const slackImage = fs.readFileSync(
    path.join(imagesDir, "slack-ops-escalation.png"),
  ).toString("base64");
  const html = fs.readFileSync(path.join(__dirname, "three-case-demo.html"), "utf8")
    .replace("__SLACK_SCREENSHOT__", `data:image/png;base64,${slackImage}`);
  const browser = await chromium.launch(executablePath ? { executablePath } : {});
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    recordVideo: { dir: videosDir, size: { width: 1440, height: 900 } },
  });
  const page = await context.newPage();
  await page.exposeFunction("runDemoCase", runScenario);
  await page.setContent(html, { waitUntil: "load" });
  const video = page.video();

  await page.waitForTimeout(2500);
  for (const id of ["answered", "escalated", "off_topic"]) {
    await page.evaluate((scenarioId) => window.beginCase(scenarioId), id);
    await page.waitForTimeout(4500);
    if (id === "escalated") {
      await page.evaluate(() => window.showSlack());
      await page.waitForTimeout(6000);
    }
  }
  await page.evaluate(() => window.showSummary());
  await page.waitForTimeout(4000);
  await page.screenshot({
    path: path.join(imagesDir, "three-case-demo-summary.png"),
    fullPage: true,
  });

  await context.close();
  await browser.close();
  const recordedPath = await video.path();
  const outputPath = path.join(videosDir, "three-case-workflow-demo.webm");
  fs.copyFileSync(recordedPath, outputPath);
  console.log(`Recorded ${path.relative(root, outputPath)}`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
