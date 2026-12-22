import type { Express, Request, Response } from "express";
import { parse as parseCookie } from "cookie";
import { COOKIE_NAME } from "@shared/const";
import { sdk } from "./_core/sdk";
import { deleteHeartbeatJob } from "./_core/heartbeat";
import * as db from "./db";
import { executeInstagramPublishAttempt } from "./instagramPublishExecution";

async function removeCompletedTask(taskUid: string, request: Request) {
  try {
    const sessionToken = parseCookie(request.headers.cookie ?? "")[COOKIE_NAME] ?? "";
    if (sessionToken) await deleteHeartbeatJob(taskUid, sessionToken);
  } catch (error) {
    console.error("[instagram-schedule] could not remove completed task", error instanceof Error ? error.message : String(error));
  }
}

async function handleScheduledInstagramPublish(req: Request, res: Response) {
  let authenticatedTaskUid: string | undefined;
  try {
    const user = await sdk.authenticateRequest(req);
    if (!user.isCron || !user.taskUid) return res.status(403).json({ error: "cron-only" });
    authenticatedTaskUid = user.taskUid;
    const attempt = await db.getSocialPublishAttemptByTaskUid(user.taskUid);
    if (!attempt) return res.json({ ok: true, skipped: "orphan" });
    if (attempt.status === "published" || attempt.status === "cancelled" || attempt.status === "failed") {
      await removeCompletedTask(user.taskUid, req);
      return res.json({ ok: true, skipped: attempt.status });
    }
    if (attempt.status !== "scheduled") return res.json({ ok: true, skipped: "not-scheduled" });
    const account = attempt.socialAccountId ? await db.getSocialAccountById(attempt.userId, attempt.socialAccountId) : undefined;
    if (!account) {
      await db.updateSocialPublishAttempt(attempt.userId, attempt.id, { status: "failed", failureCode: "account_missing", failureMessage: "The connected Instagram account could not be found." });
      await removeCompletedTask(user.taskUid, req);
      return res.json({ ok: true, status: "failed" });
    }
    try {
      const result = await executeInstagramPublishAttempt({ attempt, account, serverSecret: process.env.JWT_SECRET || "" });
      await removeCompletedTask(user.taskUid, req);
      return res.json({ ok: true, status: result.alreadyPublished ? "published" : "published", attemptId: attempt.id });
    } catch (error) {
      await removeCompletedTask(user.taskUid, req);
      return res.json({ ok: true, status: "failed", attemptId: attempt.id, error: error instanceof Error ? error.message : String(error) });
    }
  } catch (error) {
    const detail = error instanceof Error ? { message: error.message, stack: error.stack } : { message: String(error) };
    console.error("[instagram-schedule] scheduled publishing failed", error);
    return res.status(500).json({ error: detail.message, stack: detail.stack, context: { url: req.originalUrl, taskUid: authenticatedTaskUid }, timestamp: new Date().toISOString() });
  }
}

export function registerInstagramScheduledRoutes(app: Express) {
  app.post("/api/scheduled/instagram-publish", (req: Request, res: Response) => { void handleScheduledInstagramPublish(req, res); });
}
