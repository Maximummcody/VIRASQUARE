import * as db from "./db";
import { decryptSocialAccessToken } from "./socialPublishing";
import { InstagramPublishError, prepareInstagramJpeg, publishInstagramSingleImage } from "./instagramPublishing";

type Attempt = NonNullable<Awaited<ReturnType<typeof db.getSocialPublishAttemptById>>>;
type Account = NonNullable<Awaited<ReturnType<typeof db.getSocialAccountById>>>;

export async function executeInstagramPublishAttempt(input: { attempt: Attempt; account: Account; serverSecret: string }) {
  const { attempt, account } = input;
  if (attempt.status === "published") return { attempt, alreadyPublished: true };
  if (attempt.status === "publishing") throw new InstagramPublishError("This Instagram flyer is already being sent. Refresh before trying again.", "already_publishing");
  if (attempt.status !== "scheduled" && attempt.status !== "awaiting_confirmation") {
    throw new InstagramPublishError("This Instagram schedule is no longer available to publish.", "publish_not_ready");
  }
  if (account.connectionStatus !== "connected" || !account.encryptedAccessToken) {
    throw new InstagramPublishError("Reconnect your Instagram Professional account before this scheduled post can be sent.", "account_not_connected");
  }

  const claimed = await db.claimScheduledSocialPublishAttempt(attempt.userId, attempt.id);
  if (!claimed) {
    const current = await db.getSocialPublishAttemptById(attempt.userId, attempt.id);
    if (current?.status === "published") return { attempt: current, alreadyPublished: true };
    throw new InstagramPublishError("This Instagram flyer is already being sent. Refresh before trying again.", "already_publishing");
  }
  try {
    const prepared = await prepareInstagramJpeg({ userId: attempt.userId, deliverableId: attempt.deliverableId || 0, sourceAssetKey: attempt.assetKey, idempotencyKey: attempt.idempotencyKey });
    await db.updateSocialPublishAttempt(attempt.userId, attempt.id, { assetKey: prepared.assetKey, assetUrl: prepared.assetUrl });
    const provider = await publishInstagramSingleImage({
      accountId: account.externalAccountId,
      accessToken: decryptSocialAccessToken(account.encryptedAccessToken, input.serverSecret),
      publicImageUrl: prepared.publicUrl,
      caption: attempt.captionSnapshot,
      isAiGenerated: attempt.isAiGenerated,
    });
    const saved = await db.updateSocialPublishAttempt(attempt.userId, attempt.id, {
      status: "published",
      providerContainerId: provider.containerId,
      providerPostId: provider.postId,
      providerPermalink: provider.permalink,
      publishedAt: new Date(),
    });
    if (attempt.contentItemId) {
      await db.updateContentLifecycle(attempt.userId, attempt.contentItemId, "posted");
      await db.recordContentActivity({
        userId: attempt.userId,
        contentItemId: attempt.contentItemId,
        deliverableId: attempt.deliverableId || undefined,
        eventType: "posted",
        metadata: JSON.stringify({ source: "instagram_api", socialPublishAttemptId: attempt.id, instagramMediaId: provider.postId, ownerConfirmed: true, scheduled: Boolean(attempt.scheduledFor) }),
      });
    }
    return { attempt: saved, alreadyPublished: false };
  } catch (error) {
    const detail = error instanceof InstagramPublishError ? error : new InstagramPublishError("Instagram could not publish this flyer. Nothing was marked as posted; review the message and try again when ready.", "publish_unavailable");
    await db.updateSocialPublishAttempt(attempt.userId, attempt.id, { status: "failed", failureCode: detail.code, failureMessage: detail.message });
    throw detail;
  }
}
