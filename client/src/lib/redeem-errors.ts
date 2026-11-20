const STATUS_AND_BODY = /^(\d{3}): ([\s\S]*)$/;

const serverMessage = (body: string): string => {
  try {
    const parsed = JSON.parse(body);
    return typeof parsed?.message === "string" ? parsed.message : "";
  } catch {
    return "";
  }
};

export const redeemErrorMessage = (error: Error, fallback: string): string => {
  const match = STATUS_AND_BODY.exec(error.message);
  if (!match) return fallback;

  const status = Number(match[1]);
  if (status === 409) {
    return "This license has already been redeemed. If you believe this is an error, please contact support.";
  }
  if (status === 404) {
    return "License key not found. Please contact support.";
  }
  if (status === 400) {
    return serverMessage(match[2]).startsWith("No pending license key")
      ? "No pending license key found. Please start the activation process from AppSumo."
      : "Some of your details look invalid. Please check them and try again.";
  }
  return fallback;
};
