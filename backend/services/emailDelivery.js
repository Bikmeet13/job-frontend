async function sendEmailOrThrow(resend, message, { smtpTransport, smtpFrom } = {}) {
  let primaryError;
  try {
    const response = await resend.emails.send(message);
    if (response?.error || !response?.data?.id) {
      const error = new Error(response?.error?.message || "Email provider did not accept the message.");
      error.code = response?.error?.name || "EMAIL_NOT_ACCEPTED";
      throw error;
    }
    return response.data;
  } catch (error) {
    primaryError = error;
  }

  if (!smtpTransport) throw primaryError;
  try {
    const response = await smtpTransport.sendMail({ ...message, from: smtpFrom || message.from });
    if (!response?.messageId) {
      const error = new Error("Backup email provider did not accept the message.");
      error.code = "SMTP_NOT_ACCEPTED";
      throw error;
    }
    return { id: response.messageId, provider: "smtp" };
  } catch (fallbackError) {
    fallbackError.primaryCode = primaryError?.code || "RESEND_FAILED";
    throw fallbackError;
  }
}

module.exports = { sendEmailOrThrow };
