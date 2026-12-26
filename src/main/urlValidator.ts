import { UrlValidationResult } from '../shared/types';

const VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;

/**
 * Validates that a URL points to a single YouTube video (watch, youtu.be, shorts, live, embed).
 * Rejects channels, handles, playlists, and non-YouTube URLs with clear guidance.
 */
export function validateSingleYouTubeUrl(rawInput: string): UrlValidationResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      valid: false,
      errorType: 'empty',
      reason: 'Paste a YouTube video URL to get started.',
    };
  }

  let candidate = trimmed;
  if (!/^https?:\/\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      valid: false,
      errorType: 'invalid_url',
      reason: 'That does not look like a valid URL. Paste a link like https://www.youtube.com/watch?v=...',
    };
  }

  const host = parsed.hostname.toLowerCase().replace(/^(www\.|m\.|music\.)/, '');
  const isYouTube = host === 'youtube.com' || host === 'youtube-nocookie.com';
  const isYoutuBe = host === 'youtu.be';

  if (!isYouTube && !isYoutuBe) {
    return {
      valid: false,
      errorType: 'not_youtube',
      reason: 'Only YouTube single-video links are supported (youtube.com/watch?v=..., youtu.be/..., or youtube.com/shorts/...).',
    };
  }

  const pathname = parsed.pathname.replace(/\/+$/, '');
  const lowerPath = pathname.toLowerCase();

  // Reject pure playlist URLs
  if (lowerPath === '/playlist' || (isYouTube && parsed.searchParams.has('list') && !parsed.searchParams.has('v'))) {
    return {
      valid: false,
      errorType: 'playlist',
      reason: 'Playlist links are not supported. Open one video from the playlist and paste its single-video URL instead.',
    };
  }

  // Reject channel / handle / user URLs
  if (
    lowerPath.startsWith('/@') ||
    lowerPath.startsWith('/channel/') ||
    lowerPath.startsWith('/c/') ||
    lowerPath.startsWith('/user/') ||
    lowerPath === '/feed' ||
    lowerPath === '/results' ||
    lowerPath === '' ||
    lowerPath === '/'
  ) {
    return {
      valid: false,
      errorType: 'channel',
      reason: 'Channel and browse pages are not supported. Please paste a single YouTube video link (not a channel or playlist).',
    };
  }

  let videoId: string | null = null;
  let isShort = false;

  if (isYoutuBe) {
    const segment = pathname.slice(1).split('/')[0];
    if (segment && VIDEO_ID_REGEX.test(segment)) {
      videoId = segment;
    }
  } else if (lowerPath === '/watch') {
    const v = parsed.searchParams.get('v');
    if (v && VIDEO_ID_REGEX.test(v)) {
      videoId = v;
    }
  } else if (lowerPath.startsWith('/shorts/')) {
    const segment = pathname.slice('/shorts/'.length).split('/')[0];
    if (segment && VIDEO_ID_REGEX.test(segment)) {
      videoId = segment;
      isShort = true;
    }
  } else if (lowerPath.startsWith('/live/')) {
    const segment = pathname.slice('/live/'.length).split('/')[0];
    if (segment && VIDEO_ID_REGEX.test(segment)) {
      videoId = segment;
    }
  } else if (lowerPath.startsWith('/embed/')) {
    const segment = pathname.slice('/embed/'.length).split('/')[0];
    if (segment && VIDEO_ID_REGEX.test(segment)) {
      videoId = segment;
    }
  }

  if (!videoId) {
    return {
      valid: false,
      errorType: 'unknown',
      reason: 'Could not find a valid 11-character YouTube video ID in that link. Try a standard watch, youtu.be, or Shorts URL.',
    };
  }

  const canonicalUrl = isShort
    ? `https://www.youtube.com/shorts/${videoId}`
    : `https://www.youtube.com/watch?v=${videoId}`;

  // Reject watch?v=...&list=... explicitly, offering a 1-click single-video URL suggestion
  if (parsed.searchParams.has('list')) {
    return {
      valid: false,
      videoId,
      errorType: 'playlist_param',
      suggestedUrl: canonicalUrl,
      reason: 'This link includes a playlist parameter (&list=...). StyleClone Studio analyzes one video at a time.',
    };
  }

  return {
    valid: true,
    videoId,
    canonicalUrl,
  };
}

export function sanitizeFilename(raw: string): string {
  const cleaned = raw
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, 72);
  return cleaned || 'YouTube_Video';
}
