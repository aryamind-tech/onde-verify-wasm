/*
 * Copyright (c) 2026 Aryamind SARL
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     https://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

import init, { verify_owp } from "./pkg/onde_verify_wasm.js";

const drop = document.getElementById("drop");
const picker = document.getElementById("picker");
const report = document.getElementById("report");
const badge = document.getElementById("badge");
const verdictText = document.getElementById("verdict-text");
const checksBody = document.getElementById("checks-body");
const failureBox = document.getElementById("failure");
const failureCheck = document.getElementById("failure-check");
const failureAttr = document.getElementById("failure-attr");
const failureReason = document.getElementById("failure-reason");
const warningsBox = document.getElementById("warnings");
const warningsList = document.getElementById("warnings-list");
const subjectBody = document.getElementById("subject-body");

let wasmReady = init().catch((e) => {
  console.error("WASM init failed", e);
});

function preventDefault(event) {
  event.preventDefault();
  event.stopPropagation();
}

["dragenter", "dragover", "drop"].forEach((evt) => {
  drop.addEventListener(evt, preventDefault);
});

["dragenter", "dragover"].forEach((evt) => {
  drop.addEventListener(evt, () => drop.classList.add("dragover"));
});

["dragleave", "drop"].forEach((evt) => {
  drop.addEventListener(evt, () => drop.classList.remove("dragover"));
});

drop.addEventListener("drop", async (event) => {
  if (!event.dataTransfer.files.length) return;
  await handleFile(event.dataTransfer.files[0]);
});

picker.addEventListener("change", async () => {
  if (!picker.files.length) return;
  await handleFile(picker.files[0]);
});

async function handleFile(file) {
  await wasmReady;
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let result;
  try {
    result = verify_owp(bytes);
  } catch (e) {
    result = {
      result: "ERROR",
      checks: { file_format: "FAIL" },
      failure: { check: "file_format", reason: String(e), attribution: "wasm" },
      subject: {},
      warnings: [],
      events_verified: 0,
    };
  }
  render(result);
}

function render(r) {
  report.classList.add("shown");
  badge.className = "verdict-badge verdict-" + r.result;
  badge.textContent = r.result;
  verdictText.textContent =
    r.result === "VERIFIED"
      ? "Proof verifies."
      : r.result === "FAILED"
        ? "Verification failed."
        : "Could not verify.";

  checksBody.innerHTML = "";
  for (const [name, status] of Object.entries(r.checks || {})) {
    const tr = document.createElement("tr");
    const tdName = document.createElement("td");
    tdName.textContent = name.replace(/_/g, " ");
    const tdStatus = document.createElement("td");
    tdStatus.className = "check-" + status;
    tdStatus.textContent = status;
    tr.appendChild(tdName);
    tr.appendChild(tdStatus);
    checksBody.appendChild(tr);
  }

  if (r.failure) {
    failureBox.style.display = "block";
    failureCheck.textContent = r.failure.check;
    failureAttr.textContent = r.failure.attribution;
    failureReason.textContent = r.failure.reason;
  } else {
    failureBox.style.display = "none";
  }

  if (r.warnings && r.warnings.length) {
    warningsBox.style.display = "block";
    warningsList.innerHTML = "";
    for (const w of r.warnings) {
      const li = document.createElement("li");
      li.textContent = w;
      warningsList.appendChild(li);
    }
  } else {
    warningsBox.style.display = "none";
  }

  subjectBody.innerHTML = "";
  const subject = r.subject || {};
  const fields = [
    ["log", subject.log || "(none)"],
    ["producer_id", subject.producer_id || "(none)"],
    ["event_count", subject.event_count ?? 0],
    ["from_hlc", subject.from_hlc ?? 0],
    ["to_hlc", subject.to_hlc ?? 0],
  ];
  for (const [key, value] of fields) {
    const tr = document.createElement("tr");
    const tk = document.createElement("th");
    tk.textContent = key;
    const tv = document.createElement("td");
    tv.textContent = String(value);
    tr.appendChild(tk);
    tr.appendChild(tv);
    subjectBody.appendChild(tr);
  }
}
