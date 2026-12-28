const sendEmail = require('./sentEmail');

const sendOtpEmail = async (email, otp, type = 'login') => {
  if (type !== 'login' && type !== 'forgot') {
    throw new Error("Invalid OTP type. Must be 'login' or 'forgot'");
  }

  let subject = 'ChatPie | OTP Verification';
  let purposeText = 'OTP for verification';

  if (type === 'login') {
    subject = 'ChatPie | Login OTP';
    purposeText = 'OTP for logging into your account';
  } else if (type === 'forgot') {
    subject = 'ChatPie | Password Reset OTP';
    purposeText = 'OTP to reset your password';
  }

  const html = `
    <div style="font-family: 'Segoe UI', Tahoma, Geneva, Verdana, sans-serif; background-color: #f1f5f9; padding: 40px 20px; color: #0f172a;">
      <div style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 24px; overflow: hidden; border: 1px solid #dbeafe;">
        <div style="background: linear-gradient(135deg, #2563EB 0%, #0EA5E9 100%); padding: 30px; text-align: center;">
          <h1 style="color: #ffffff; margin: 0; font-size: 28px; font-weight: 800; letter-spacing: -0.5px;">ChatPie</h1>
        </div>
        <div style="padding: 40px; text-align: center;">
          <h2 style="color: #0f172a; margin-bottom: 10px; font-size: 22px;">Verification Code</h2>
          <p style="color: #64748b; font-size: 16px; margin-bottom: 30px;">
            Hello! Use the following code for your ${purposeText}.
          </p>
          <div style="background-color: #eff6ff; border: 2px dashed #60a5fa; border-radius: 16px; padding: 20px; margin-bottom: 30px;">
            <span style="font-size: 42px; font-weight: 800; color: #2563EB; letter-spacing: 12px; font-family: monospace;">${otp}</span>
          </div>
          <p style="color: #ef4444; font-size: 14px; font-weight: 600;">
            This OTP is valid for 3 minutes only.
          </p>
        </div>
        <div style="padding: 30px; background-color: #f8fafc; border-top: 1px solid #e2e8f0; text-align: center;">
          <p style="color: #94a3b8; font-size: 14px; margin: 0;">
            If you didn't request this code, you can safely ignore this email.
          </p>
          <p style="color: #334155; font-size: 14px; margin-top: 20px; font-weight: 700;">
            Best Regards,<br>
            <span style="color: #2563EB;">ChatPie Team</span>
          </p>
        </div>
      </div>
      <div style="text-align: center; margin-top: 20px; color: #9ca3af; font-size: 12px;">
        © ${new Date().getFullYear()} ChatPie. All rights reserved.
      </div>
    </div>
  `;

  return sendEmail(email, subject, html);
};

module.exports = sendOtpEmail;
