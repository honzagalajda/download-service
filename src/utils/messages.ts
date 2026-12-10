// Codes from VidKraken's openapi.json: ApiError.code (submit refused) and DownloadErrorCode (job failed).
// VidKraken may add codes; unknown ones get the caller's fallback.
const MESSAGES = new Map<unknown, string>(
  Object.entries({
    VIDEO_NOT_FOUND: "This video wasn't found. It may be private or deleted.",
    LIMIT_REACHED: "This month's download allowance is used up.",
    AGE_RESTRICTED: 'This video is age-restricted.',
    MEMBERS_ONLY: "This video is for the channel's members only.",
    PAYMENT_REQUIRED: 'This video has to be bought or rented.',
    PRIVATE_VIDEO: 'This video is private.',
    VIDEO_PREMIERE: "This premiere hasn't started yet. Try again once it airs.",
    GEO_RESTRICTED: "This video isn't available in the download region.",
    VIDEO_PROCESSING: 'YouTube is still processing this video. Try again later.',
    VIDEO_UNAVAILABLE: 'This video is unavailable.',
    DRM_PROTECTED: 'This video is copy-protected (DRM).',
    FORMAT_UNAVAILABLE: "This video's audio isn't available.",
    LIVE_STREAM_IN_PROGRESS: 'This live stream is still running. Try again once it ends.',
    COPYRIGHTED_MUSIC: "This video's music is copyrighted and can't be downloaded.",
    NO_DOWNLOAD_OPT_OUT: 'The creator has turned off downloads for this video.',
    FILE_TOO_LARGE: 'This video is too long to download.',
  }),
)

export const readableError = (code: unknown, fallback: string) => MESSAGES.get(code) ?? fallback
