/** Ten calls a minute per IP address, for every `start` and `finish` of every purpose (“0016 Error contract and request ids”). */
export async function signInRateLimited(
  request: Request,
  environment: { SIGN_IN_RATE_LIMITER: RateLimit },
): Promise<boolean> {
  const key = request.headers.get("cf-connecting-ip") ?? "127.0.0.1";
  const { success } = await environment.SIGN_IN_RATE_LIMITER.limit({ key });
  return !success;
}
