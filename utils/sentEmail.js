const transporter  = require("../config/emailConfig");
 



const sendEmail = async (to, subject, htmlBody, pdfBuffer = null, pdfName = null) => {
  const mailOptions = {
    from: process.env.SMTP_USER,
    to,
    subject,
    html: htmlBody,
    attachments: [],
  };
 
  // If a PDF buffer is provided, attach it
  if (pdfBuffer && pdfName) {
    mailOptions.attachments.push({
      filename: pdfName,
      content: pdfBuffer,
      contentType: "application/pdf",
    });
  }
 
  await transporter.sendMail(mailOptions);
};
 
module.exports = sendEmail;