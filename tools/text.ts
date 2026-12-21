// Shared text handling for the gates that read the tree as text.

/**
 * Control bytes stripped, never a reason to skip the file: a file skipped as binary for a NUL goes unscanned,
 * and a file that cannot be scanned is a hole in every gate. So strip the bytes, scan the text; tools/check-bytes
 * is what makes the bytes themselves visible.
 */
export function scrub(text: string): string {
    // eslint-disable-next-line no-control-regex
    return text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ');
}
