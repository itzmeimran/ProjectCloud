// Never return provider messages, object locators, signed URLs or credentials.
// A bare 403 (including S3 HEAD) does not prove that the account hit a cap.
export class ProviderFailure extends Error {
  constructor(readonly status: number, detail = "") {
    super(status === 403 && /(?:download|transaction|usage|storage)[ _-]?cap[ _-]?exceeded|\bcap_exceeded\b/i.test(detail)
      ? "storage_limit" : "storage_provider");
  }
}

export function providerFailure(error: unknown) {
  if (error instanceof ProviderFailure) return error;
  const aws = error as { $metadata?: { httpStatusCode?: number }; name?: string; message?: string } | null;
  const status = aws?.$metadata?.httpStatusCode;
  if (typeof status !== "number" || (status !== 403 && status !== 429 && status < 500)) return;
  return new ProviderFailure(status, String(aws?.name) + " " + String(aws?.message));
}
