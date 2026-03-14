const express = require("express");
const axios = require("axios");
const fs = require("fs");
const crypto = require("crypto");

const app = express();
app.use(express.json());

const PORT = process.env.ORCHESTRATOR_PORT || 3000;

const PAYMENT_URL = process.env.PAYMENT_URL;
const INVENTORY_URL = process.env.INVENTORY_URL;
const SHIPPING_URL = process.env.SHIPPING_URL;
const NOTIFICATION_URL = process.env.NOTIFICATION_URL;

const DATA_DIR = "/data";
const IDEMP_DIR = `${DATA_DIR}/idempotency`;
const TRACE_DIR = `${DATA_DIR}/traces`;

fs.mkdirSync(IDEMP_DIR, { recursive: true });
fs.mkdirSync(TRACE_DIR, { recursive: true });

const TIMEOUT = 5000;

function hashPayload(payload) {
  return crypto.createHash("sha256").update(JSON.stringify(payload)).digest("hex");
}

function loadIdempotency(key) {
  const path = `${IDEMP_DIR}/${key}.json`;
  if (!fs.existsSync(path)) return null;
  return JSON.parse(fs.readFileSync(path));
}

function saveIdempotency(key, payloadHash, response) {
  fs.writeFileSync(
    `${IDEMP_DIR}/${key}.json`,
    JSON.stringify({ payloadHash, response }, null, 2)
  );
}

function saveTrace(traceId, data) {
  fs.writeFileSync(
    `${TRACE_DIR}/${traceId}.json`,
    JSON.stringify(data, null, 2)
  );
}

async function call(url, payload) {
  const res = await axios.post(url, payload, {
    timeout: TIMEOUT,
    validateStatus: () => true
  });

  if (res.status >= 400 || res.data?.ok === false || res.data?.error) {
    const err = new Error("service_failed");
    err.response = res;
    throw err;
  }

  return res.data;
}

async function runStep(trace, step, url, payload) {
  const start = Date.now();

  await call(url, payload);

  const end = Date.now();

  trace.push({
    step,
    status: "success",
    startedAt: new Date(start).toISOString(),
    finishedAt: new Date(end).toISOString(),
    durationMs: end - start
  });
}

app.get("/health", (req, res) => {
  res.json({ status: "ok" });
});

app.post("/checkout", async (req, res) => {

  const payload = req.body;
  const key = req.headers["idempotency-key"];
  const payloadHash = hashPayload(payload);

  if (key) {
    const existing = loadIdempotency(key);

    if (existing) {
      if (existing.payloadHash !== payloadHash) {
        return res.status(409).json({
          code: "idempotency_payload_mismatch"
        });
      }

      return res
        .status(existing.response.status)
        .json(existing.response.body);
    }
  }

  const trace = [];
  const traceId = crypto.randomUUID();
  const orderId = payload.orderId || crypto.randomUUID();

  const basePayload = { ...payload, orderId };

  try {

    await runStep(
      trace,
      "payment_authorize",
      `${PAYMENT_URL}/payment/authorize`,
      basePayload
    );

    await runStep(
      trace,
      "inventory_reserve",
      `${INVENTORY_URL}/inventory/reserve`,
      basePayload
    );

    await runStep(
      trace,
      "shipping_create",
      `${SHIPPING_URL}/shipping/create`,
      basePayload
    );

    await runStep(
      trace,
      "payment_capture",
      `${PAYMENT_URL}/payment/capture`,
      basePayload
    );

    const body = {
      orderId,
      status: "completed",
      trace
    };

    saveTrace(traceId, body);

    if (key) {
      saveIdempotency(key, payloadHash, {
        status: 200,
        body
      });
    }

    return res.status(200).json(body);

  } catch (err) {

    if (err.code === "ECONNABORTED") {

      try {
        await runStep(
          trace,
          "inventory_release",
          `${INVENTORY_URL}/inventory/release`,
          basePayload
        );

        await runStep(
          trace,
          "payment_refund",
          `${PAYMENT_URL}/payment/refund`,
          basePayload
        );
      } catch {}

      const body = {
        orderId,
        status: "failed",
        code: "timeout",
        trace
      };

      saveTrace(traceId, body);

      if (key) {
        saveIdempotency(key, payloadHash, {
          status: 504,
          body
        });
      }

      return res.status(504).json(body);
    }

    try {

      await runStep(
        trace,
        "payment_refund",
        `${PAYMENT_URL}/payment/refund`,
        basePayload
      );

    } catch {

      const body = {
        orderId,
        status: "failed",
        code: "compensation_failed",
        trace
      };

      saveTrace(traceId, body);

      if (key) {
        saveIdempotency(key, payloadHash, {
          status: 422,
          body
        });
      }

      return res.status(422).json(body);
    }

    const body = {
      orderId,
      status: "failed",
      code: "failed",
      trace
    };

    saveTrace(traceId, body);

    if (key) {
      saveIdempotency(key, payloadHash, {
        status: 422,
        body
      });
    }

    return res.status(422).json(body);
  }
});

app.listen(PORT, () => {
  console.log(`orchestrator running on ${PORT}`);
});