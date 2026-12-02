using MailKit.Net.Smtp;
using MailKit.Security;
using MimeKit;
using Microsoft.AspNetCore.Hosting;
using System.Net;
using System.Net.Security;
using System.Net.Sockets;
using System.Security.Cryptography;

namespace Inner_Tide.Services {
    public interface IEmailService {
        Task SendVerificationEmailAsync(string recipient, string code, CancellationToken cancellationToken);
    }

    public sealed class EmailDeliveryException : Exception {
        public EmailDeliveryException(string message) : base(message) { }
        public EmailDeliveryException(string message, Exception innerException) : base(message, innerException) { }
    }

    public sealed class EmailService : IEmailService {
        private readonly IConfiguration configuration;
        private readonly ILogger<EmailService> logger;
        private readonly IWebHostEnvironment environment;

        public EmailService(
            IConfiguration configuration,
            ILogger<EmailService> logger,
            IWebHostEnvironment environment) {
            this.configuration = configuration;
            this.logger = logger;
            this.environment = environment;
        }

        public async Task SendVerificationEmailAsync(string recipient, string code, CancellationToken cancellationToken) {
            var smtpServer = configuration["EmailSettings:SmtpServer"];
            var portValue = configuration["EmailSettings:Port"];
            var senderName = configuration["EmailSettings:SenderName"];
            var senderEmail = configuration["EmailSettings:SenderEmail"];
            var username = configuration["EmailSettings:Username"];
            var password = configuration["EmailSettings:Password"];

            if (string.IsNullOrWhiteSpace(smtpServer)
                || !int.TryParse(portValue, out var port)
                || port is < 1 or > 65535
                || string.IsNullOrWhiteSpace(senderName)
                || string.IsNullOrWhiteSpace(senderEmail)
                || string.IsNullOrWhiteSpace(username)
                || string.IsNullOrWhiteSpace(password)) {
                throw new EmailDeliveryException("Email server settings are incomplete.");
            }

            var message = new MimeMessage();
            message.From.Add(new MailboxAddress(senderName, senderEmail));
            message.To.Add(MailboxAddress.Parse(recipient));
            message.Subject = "Your Inner Tide email verification code";

            var encodedCode = WebUtility.HtmlEncode(code);
            message.Body = new BodyBuilder {
                HtmlBody = $"""
                    <div style="font-family:Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px;color:#10243a">
                        <h1 style="font-size:24px">Verify your email address</h1>
                        <p>Enter this code to verify your email address and continue:</p>
                        <p style="font-size:32px;font-weight:bold;letter-spacing:8px">{encodedCode}</p>
                        <p>This code expires in 10 minutes. If you did not request it, you can ignore this email.</p>
                    </div>
                    """,
                TextBody = $"Your Inner Tide email verification code is {code}. It expires in 10 minutes."
            }.ToMessageBody();

            using var client = new SmtpClient();
            if (environment.IsDevelopment()) {
                client.CheckCertificateRevocation = false;
                logger.LogWarning(
                    "SMTP certificate revocation checking is disabled in Development because revocation services are unreachable. Certificate trust and hostname checks remain enabled.");
            }

            client.ServerCertificateValidationCallback = (_, _, chain, sslPolicyErrors) => {
                if (sslPolicyErrors != SslPolicyErrors.None) {
                    var chainStatus = chain == null
                        ? "No certificate chain was provided."
                        : string.Join("; ", chain.ChainStatus.Select(status =>
                            $"{status.Status}: {status.StatusInformation?.Trim()}"));
                    logger.LogError(
                        "SMTP TLS certificate validation failed for {SmtpServer}:{SmtpPort}. Policy errors: {PolicyErrors}. Chain status: {ChainStatus}",
                        smtpServer,
                        port,
                        sslPolicyErrors,
                        chainStatus);
                }

                return sslPolicyErrors == SslPolicyErrors.None;
            };

            try {
                await client.ConnectAsync(smtpServer, port, SecureSocketOptions.StartTls, cancellationToken);
                await client.AuthenticateAsync(username, password, cancellationToken);
                var sendResult = await client.SendAsync(
                    FormatOptions.Default,
                    new SmtpSendRequest(message),
                    cancellationToken);
                if (sendResult.AcceptedRecipients.Count == 0) {
                    throw new EmailDeliveryException("The email server did not accept the recipient.");
                }
                await client.DisconnectAsync(true, cancellationToken);
            } catch (SmtpCommandException exception) {
                throw new EmailDeliveryException("The email server rejected the verification email.", exception);
            } catch (SmtpProtocolException exception) {
                throw new EmailDeliveryException("The email server could not complete the verification email request.", exception);
            } catch (MailKit.Security.AuthenticationException exception) {
                throw new EmailDeliveryException("The email server rejected its configured credentials.", exception);
            } catch (System.Security.Authentication.AuthenticationException exception) {
                throw new EmailDeliveryException("A secure connection to the email server could not be established.", exception);
            } catch (SocketException exception) {
                throw new EmailDeliveryException("The email server could not be reached.", exception);
            } catch (IOException exception) {
                throw new EmailDeliveryException("The email server connection was interrupted.", exception);
            }
        }

        public static string GenerateVerificationCode() {
            return RandomNumberGenerator.GetInt32(0, 10000).ToString("D4");
        }
    }
}
