export const REQUEST_MARKER = '@r'

export interface RequestSplit {
  isRequest: boolean
  body: string
}

// Only a leading marker counts, and only followed by a space or a line break: "@r draft" is a
// request, "@read the notes" and a bare "@r" are not. A marker with nothing after it is a bare "@r",
// so it is not a request either: no path would ever answer it, and it must not swallow the margin
// comment the row would otherwise get.
export function splitRequestPrefix(text: string): RequestSplit {
  if (!text.startsWith(REQUEST_MARKER)) return { isRequest: false, body: text }
  const after = text.slice(REQUEST_MARKER.length)
  const delimiter = after.charAt(0)
  if (delimiter !== ' ' && delimiter !== '\n') return { isRequest: false, body: text }
  const body = after.slice(1)
  if (body.trim() === '') return { isRequest: false, body: text }
  return { isRequest: true, body }
}

export function isRequestText(text: string): boolean {
  return splitRequestPrefix(text).isRequest
}

export function stripRequestPrefix(text: string): string {
  return splitRequestPrefix(text).body
}
