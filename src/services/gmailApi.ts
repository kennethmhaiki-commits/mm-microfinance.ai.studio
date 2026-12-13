import { WorkspaceAuthExpiredError } from './googleSlidesApi';

const GMAIL_API_BASE = 'https://gmail.googleapis.com/gmail/v1/users/me';

export interface GmailProfile {
  emailAddress: string;
  messagesTotal?: number;
  threadsTotal?: number;
  historyId?: string;
}

export interface GmailLabel {
  id: string;
  name: string;
  type?: 'system' | 'user';
  messagesTotal?: number;
  messagesUnread?: number;
}

export interface GmailHeader {
  name: string;
  value: string;
}

export interface GmailMessagePart {
  partId?: string;
  mimeType?: string;
  filename?: string;
  headers?: GmailHeader[];
  body?: {
    attachmentId?: string;
    size?: number;
    data?: string;
  };
  parts?: GmailMessagePart[];
}

export interface GmailRawMessage {
  id: string;
  threadId: string;
  labelIds?: string[];
  snippet?: string;
  internalDate?: string;
  payload?: GmailMessagePart;
}

export interface GmailMessageSummary {
  id: string;
  threadId: string;
  labelIds: string[];
  snippet: string;
  from: string;
  to: string;
  subject: string;
  date: string;
  messageIdHeader: string;
  internalDateMs: number;
  isUnread: boolean;
  isStarred: boolean;
}

export interface GmailAttachmentMeta {
  filename: string;
  mimeType: string;
  size: number;
}

export interface GmailMessageDetail extends GmailMessageSummary {
  bodyText: string;
  attachments: GmailAttachmentMeta[];
}

async function gmailFetch(
  path: string,
  accessToken: string,
  init?: RequestInit,
): Promise<Response> {
  const res = await fetch(`${GMAIL_API_BASE}${path}`, {
    ...init,
    headers: {
      ...(init?.headers || {}),
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (res.status === 401 || res.status === 403) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    if (res.status === 401) {
      throw new WorkspaceAuthExpiredError(
        'Muda wa kikao cha Gmail umeisha. Tafadhali ingia tena na Google.',
      );
    }
    throw new Error(
      errBody.error?.message ||
        'Huna ruhusa ya kufikia Gmail. Tafadhali ingia tena na Google ili kuruhusu Gmail.',
    );
  }

  if (!res.ok) {
    const errBody = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    throw new Error(errBody.error?.message || `Gmail API imerudisha hitilafu (${res.status}).`);
  }

  return res;
}

function decodeBase64UrlUtf8(raw: string): string {
  if (!raw) return '';
  try {
    const normalized = raw.replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (normalized.length % 4)) % 4;
    const padded = normalized + '='.repeat(padLen);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return new TextDecoder('utf-8').decode(bytes);
  } catch {
    return '';
  }
}

function encodeBase64UrlUtf8(raw: string): string {
  const bytes = new TextEncoder().encode(raw);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function encodeMimeHeaderValue(value: string): string {
  const sanitized = value.replace(/[\r\n]+/g, ' ').trim();
  if (/^[\x20-\x7E]*$/.test(sanitized)) {
    return sanitized;
  }
  const bytes = new TextEncoder().encode(sanitized);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return `=?UTF-8?B?${btoa(binary)}?=`;
}

function sanitizeHeaderAddress(value: string): string {
  return value.replace(/[\r\n<>]+/g, ' ').trim();
}

function htmlToSafePlainText(html: string): string {
  if (!html) return '';
  let text = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/tr|\/h[1-6])\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  text = text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");

  return text
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function getHeader(headers: GmailHeader[] | undefined, targetName: string): string {
  if (!headers) return '';
  const lower = targetName.toLowerCase();
  return headers.find((h) => h.name.toLowerCase() === lower)?.value || '';
}

function extractBodyAndAttachments(part: GmailMessagePart | undefined): {
  plainText: string;
  htmlText: string;
  attachments: GmailAttachmentMeta[];
} {
  const result = {
    plainText: '',
    htmlText: '',
    attachments: [] as GmailAttachmentMeta[],
  };
  if (!part) return result;

  const walk = (node: GmailMessagePart) => {
    if (node.filename && node.filename.trim()) {
      result.attachments.push({
        filename: node.filename.trim(),
        mimeType: node.mimeType || 'application/octet-stream',
        size: Number(node.body?.size || 0),
      });
    }

    const mime = (node.mimeType || '').toLowerCase();
    if (node.body?.data) {
      if (mime === 'text/plain' && !result.plainText) {
        result.plainText = decodeBase64UrlUtf8(node.body.data);
      } else if (mime === 'text/html' && !result.htmlText) {
        result.htmlText = decodeBase64UrlUtf8(node.body.data);
      } else if (!mime && !result.plainText) {
        result.plainText = decodeBase64UrlUtf8(node.body.data);
      }
    }

    if (Array.isArray(node.parts)) {
      for (const child of node.parts) {
        walk(child);
      }
    }
  };

  walk(part);
  return result;
}

function mapRawToSummary(raw: GmailRawMessage): GmailMessageSummary {
  const headers = raw.payload?.headers;
  const labelIds = Array.isArray(raw.labelIds) ? raw.labelIds : [];
  return {
    id: raw.id,
    threadId: raw.threadId,
    labelIds,
    snippet: htmlToSafePlainText(raw.snippet || ''),
    from: getHeader(headers, 'From') || '(Haijulikani)',
    to: getHeader(headers, 'To'),
    subject: getHeader(headers, 'Subject') || '(Bila Kichwa)',
    date: getHeader(headers, 'Date'),
    messageIdHeader: getHeader(headers, 'Message-ID'),
    internalDateMs: Number(raw.internalDate || 0),
    isUnread: labelIds.includes('UNREAD'),
    isStarred: labelIds.includes('STARRED'),
  };
}

export async function getGmailProfile(accessToken: string): Promise<GmailProfile> {
  const res = await gmailFetch('/profile', accessToken);
  return (await res.json()) as GmailProfile;
}

export async function listGmailLabels(accessToken: string): Promise<GmailLabel[]> {
  const res = await gmailFetch('/labels', accessToken);
  const data = (await res.json()) as { labels?: GmailLabel[] };
  return Array.isArray(data.labels) ? data.labels : [];
}

export async function listGmailMessages(
  accessToken: string,
  options?: { q?: string; labelId?: string; maxResults?: number },
): Promise<GmailMessageSummary[]> {
  const params = new URLSearchParams({
    maxResults: String(options?.maxResults ?? 20),
  });
  if (options?.q && options.q.trim()) {
    params.set('q', options.q.trim());
  }
  if (options?.labelId && options.labelId !== 'ALL') {
    params.set('labelIds', options.labelId);
  }

  const listRes = await gmailFetch(`/messages?${params.toString()}`, accessToken);
  const listData = (await listRes.json()) as { messages?: { id: string; threadId: string }[] };
  const refs = Array.isArray(listData.messages) ? listData.messages : [];
  if (refs.length === 0) return [];

  const metaParams = new URLSearchParams({ format: 'metadata' });
  for (const hdr of ['From', 'To', 'Subject', 'Date', 'Message-ID']) {
    metaParams.append('metadataHeaders', hdr);
  }

  const details = await Promise.all(
    refs.slice(0, 20).map(async (ref) => {
      const r = await gmailFetch(
        `/messages/${encodeURIComponent(ref.id)}?${metaParams.toString()}`,
        accessToken,
      );
      return (await r.json()) as GmailRawMessage;
    }),
  );

  return details.map(mapRawToSummary);
}

export async function getGmailMessageDetail(
  accessToken: string,
  messageId: string,
): Promise<GmailMessageDetail> {
  const res = await gmailFetch(
    `/messages/${encodeURIComponent(messageId)}?format=full`,
    accessToken,
  );
  const raw = (await res.json()) as GmailRawMessage;
  const summary = mapRawToSummary(raw);
  const { plainText, htmlText, attachments } = extractBodyAndAttachments(raw.payload);
  const bodyText =
    plainText.trim() ||
    (htmlText ? htmlToSafePlainText(htmlText) : '') ||
    summary.snippet ||
    '(Ujumbe hauna maudhui ya maandishi)';

  return {
    ...summary,
    bodyText,
    attachments,
  };
}

function buildRfc2822Message(payload: {
  to: string;
  subject: string;
  body: string;
  inReplyTo?: string;
}): string {
  const safeTo = sanitizeHeaderAddress(payload.to);
  if (!safeTo || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(safeTo)) {
    throw new Error('Weka anwani sahihi ya barua pepe ya mpokeaji.');
  }
  const lines = [
    `To: ${safeTo}`,
    `Subject: ${encodeMimeHeaderValue(payload.subject || 'Taarifa kutoka MM-MICROFINANCE')}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: 8bit',
  ];
  if (payload.inReplyTo && payload.inReplyTo.trim()) {
    const cleanReplyId = payload.inReplyTo.replace(/[\r\n]+/g, '').trim();
    lines.push(`In-Reply-To: ${cleanReplyId}`);
    lines.push(`References: ${cleanReplyId}`);
  }
  lines.push('', payload.body.trim());
  return encodeBase64UrlUtf8(lines.join('\r\n'));
}

export async function sendGmailMessage(
  accessToken: string,
  payload: {
    to: string;
    subject: string;
    body: string;
    threadId?: string;
    inReplyTo?: string;
  },
): Promise<{ id: string; threadId: string }> {
  const raw = buildRfc2822Message(payload);
  const bodyObj: Record<string, string> = { raw };
  if (payload.threadId) {
    bodyObj.threadId = payload.threadId;
  }

  const res = await gmailFetch('/messages/send', accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(bodyObj),
  });
  return (await res.json()) as { id: string; threadId: string };
}

export async function createGmailDraft(
  accessToken: string,
  payload: {
    to: string;
    subject: string;
    body: string;
  },
): Promise<{ id: string }> {
  const raw = buildRfc2822Message(payload);
  const res = await gmailFetch('/drafts', accessToken, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: { raw },
    }),
  });
  return (await res.json()) as { id: string };
}

export async function modifyGmailMessageLabels(
  accessToken: string,
  messageId: string,
  payload: { addLabelIds?: string[]; removeLabelIds?: string[] },
): Promise<GmailRawMessage> {
  const res = await gmailFetch(
    `/messages/${encodeURIComponent(messageId)}/modify`,
    accessToken,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        addLabelIds: payload.addLabelIds || [],
        removeLabelIds: payload.removeLabelIds || [],
      }),
    },
  );
  return (await res.json()) as GmailRawMessage;
}

export async function trashGmailMessage(
  accessToken: string,
  messageId: string,
): Promise<void> {
  await gmailFetch(`/messages/${encodeURIComponent(messageId)}/trash`, accessToken, {
    method: 'POST',
  });
}
