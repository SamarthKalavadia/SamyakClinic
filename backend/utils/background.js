const { waitUntil } = require("@vercel/functions");

/**
 * Keep async background tasks (such as email delivery) alive on Vercel
 * Serverless / Fluid Compute after the HTTP response has been sent.
 * @param {Promise<any> | (() => Promise<any>)} task
 */
function runInBackground(task) {
  const promise = Promise.resolve()
    .then(() => (typeof task === "function" ? task() : task))
    .catch((err) => {
      console.error("[BG_TASK_ERROR]", err);
    });

  try {
    waitUntil(promise);
  } catch {
    // Outside Vercel runtime (e.g. local Node.js), promise runs normally
  }

  return promise;
}

module.exports = { runInBackground };
