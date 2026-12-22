const TRANSIENT_GATEWAY_STATUSES = new Set([502, 503, 504]);

export const isTransientGatewayError = (error) => TRANSIENT_GATEWAY_STATUSES.has(Number(error?.response?.status));

export const retryTransientServiceRequest = async (request, {
  retries = 3,
  delayMs = 1200,
  sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
} = {}) => {
  let attempt = 0;
  while (true) {
    try {
      return await request();
    } catch (error) {
      if (!isTransientGatewayError(error) || attempt >= retries) throw error;
      await sleep(Math.min(delayMs * (2 ** attempt), 6000));
      attempt += 1;
    }
  }
};
