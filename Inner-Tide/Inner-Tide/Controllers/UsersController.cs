using Azure.Identity;
using Inner_Tide.Data;
using Inner_Tide.Models;
using Inner_Tide.Services;
using Inner_Tide.ViewModels;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Caching.Distributed;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Inner_Tide.Controllers {
    public class AddCoinModel() {
        public int Amount { get; set; }
    }

    public class UsersController : Controller {
        private readonly SignInManager<User> signInManager;
        private readonly UserManager<User> userManager;
        private readonly HttpClient _httpClient;
        private readonly ILogger<UsersController> _logger;
        private readonly LevelRewardUnlockSettings _levelRewardUnlockSettings;
        private readonly IEmailService emailService;
        private readonly IDistributedCache distributedCache;
        private readonly IWebHostEnvironment _environment;
        private readonly IDataProtector registrationCodeProtector;
        private readonly IDataProtector emailChangeCodeProtector;
        private readonly IDataProtector passwordResetCodeProtector;

        private static readonly TimeSpan RegistrationCodeLifetime = TimeSpan.FromMinutes(10);
        private static readonly TimeSpan RegistrationCodeCooldown = TimeSpan.FromSeconds(30);
        private const int RegistrationCodeLength = 4;
        private const int RegistrationCodeMaxAttempts = 5;

        // Shared db connection obj
        ApplicationDbContext _context;

        public UsersController(
            SignInManager<User> signInManager,
            UserManager<User> userManager,
            ApplicationDbContext context,
            HttpClient httpClient,
            ILogger<UsersController> logger,
            LevelRewardUnlockSettings levelRewardUnlockSettings,
            IEmailService emailService,
            IDistributedCache distributedCache,
            IDataProtectionProvider dataProtectionProvider,
            IWebHostEnvironment environment) {
            this.signInManager = signInManager;
            this.userManager = userManager;
            _context = context;
            _httpClient = httpClient;
            _logger = logger;
            _levelRewardUnlockSettings = levelRewardUnlockSettings;
            this.emailService = emailService;
            this.distributedCache = distributedCache;
            _environment = environment;
            registrationCodeProtector = dataProtectionProvider.CreateProtector("InnerTide.RegistrationCode.v1");
            emailChangeCodeProtector = dataProtectionProvider.CreateProtector("InnerTide.EmailChangeCode.v1");
            passwordResetCodeProtector = dataProtectionProvider.CreateProtector("InnerTide.PasswordResetCode.v1");
        }

        public IActionResult Index() {
            return View(new AccountViewModel {
                Register = new RegisterViewModel(),
                Login = new LoginViewModel()
            });
        }

        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> Register(AccountViewModel model) {
            RegisterViewModel user = model.Register;

            //Ensure That the Login Form Isn't Checked
            ModelState.Remove("Login.EmailOrUserName");
            ModelState.Remove("Login.Password");

            if (!ModelState.IsValid) {
                return RegistrationFailure(model);
            }

            var duplicateEmail = await userManager.FindByEmailAsync(user.Email);
            var duplicateUsername = await userManager.FindByNameAsync(user.UserName);

            if (duplicateEmail != null) {
                ModelState.AddModelError("Register.Email", "Email is already in use.");
            }
            if (duplicateUsername != null) {
                ModelState.AddModelError("Register.UserName", "Username is already in use.");
            }

            var candidateUser = new User {
                UserName = user.UserName,
                Email = user.Email,
            };

            foreach (var userValidator in userManager.UserValidators) {
                var validationResult = await userValidator.ValidateAsync(userManager, candidateUser);
                foreach (var error in validationResult.Errors) {
                    if ((error.Code == "DuplicateEmail" && duplicateEmail != null)
                        || (error.Code == "DuplicateUserName" && duplicateUsername != null)) {
                        continue;
                    }

                    var field = error.Code is "InvalidEmail" or "DuplicateEmail"
                        ? "Register.Email"
                        : "Register.UserName";
                    ModelState.AddModelError(field, error.Description);
                }
            }

            foreach (var passwordValidator in userManager.PasswordValidators) {
                var validationResult = await passwordValidator.ValidateAsync(userManager, candidateUser, user.Password);
                foreach (var error in validationResult.Errors) {
                    ModelState.AddModelError("Register.Password", error.Description);
                }
            }

            if (!ModelState.IsValid) {
                return RegistrationFailure(model);
            }

            var emailCacheKey = GetRegistrationEmailCacheKey(user.Email);
            var cooldownKey = GetRegistrationCooldownCacheKey(user.Email);
            if (await distributedCache.GetStringAsync(cooldownKey, HttpContext.RequestAborted) != null) {
                ModelState.AddModelError("Register.Email", "Please wait 30 seconds before requesting another code.");
                return RegistrationFailure(model);
            }

            var challengeId = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
            var pendingKey = GetPendingRegistrationCacheKey(challengeId);
            var pendingRegistration = new PendingRegistration(
                user.Email,
                user.UserName,
                userManager.PasswordHasher.HashPassword(candidateUser, user.Password),
                EmailService.GenerateVerificationCode(),
                RegistrationCodeMaxAttempts,
                DateTimeOffset.UtcNow.Add(RegistrationCodeLifetime));
            var cacheOptions = new DistributedCacheEntryOptions {
                AbsoluteExpiration = pendingRegistration.ExpiresAt
            };

            await StorePendingRegistrationAsync(pendingKey, pendingRegistration, cacheOptions);
            await distributedCache.SetStringAsync(emailCacheKey, challengeId, cacheOptions, HttpContext.RequestAborted);
            await distributedCache.SetStringAsync(
                cooldownKey,
                "1",
                new DistributedCacheEntryOptions { AbsoluteExpirationRelativeToNow = RegistrationCodeCooldown },
                HttpContext.RequestAborted);

            try {
                await emailService.SendVerificationEmailAsync(
                    user.Email,
                    pendingRegistration.Code,
                    HttpContext.RequestAborted);
            } catch (EmailDeliveryException exception) {
                _logger.LogError(exception, "Could not send an account verification code.");
                await distributedCache.RemoveAsync(pendingKey, HttpContext.RequestAborted);
                await distributedCache.RemoveAsync(emailCacheKey, HttpContext.RequestAborted);
                await distributedCache.RemoveAsync(cooldownKey, HttpContext.RequestAborted);
                ModelState.AddModelError(
                    "Register.Email",
                    $"We couldn't send a verification code. {exception.Message} Please check the email settings and try again.");
                return RegistrationFailure(
                    CreateAccountViewModel(user.Email, user.UserName),
                    StatusCodes.Status502BadGateway);
            }

            if (IsAjaxRequest()) {
                if (_environment.IsDevelopment()) {
                    return Json(new {
                        success = true,
                        email = user.Email,
                        challengeId,
                        developmentCode = pendingRegistration.Code
                    });
                }

                return Json(new {
                    success = true,
                    email = user.Email,
                    challengeId
                });
            }

            if (_environment.IsDevelopment()) {
                ViewData["DevelopmentRegistrationCode"] = pendingRegistration.Code;
            }

            return ShowRegistrationCode(user.Email, user.UserName, challengeId);
        }

        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> ResendRegistrationCode(string? challengeId) {
            if (string.IsNullOrWhiteSpace(challengeId)
                || challengeId.Length != 64
                || !challengeId.All(Uri.IsHexDigit)) {
                return StatusCode(StatusCodes.Status400BadRequest, new {
                    success = false,
                    message = "This verification request is invalid. Please register again."
                });
            }

            challengeId = challengeId.ToUpperInvariant();
            var pendingKey = GetPendingRegistrationCacheKey(challengeId);
            var pendingRegistration = await GetPendingRegistrationAsync(pendingKey);
            if (pendingRegistration == null || pendingRegistration.ExpiresAt <= DateTimeOffset.UtcNow) {
                return StatusCode(StatusCodes.Status410Gone, new {
                    success = false,
                    message = "This verification code has expired. Please register again."
                });
            }

            var emailCacheKey = GetRegistrationEmailCacheKey(pendingRegistration.Email);
            var currentChallengeId = await distributedCache.GetStringAsync(emailCacheKey, HttpContext.RequestAborted);
            if (!string.Equals(currentChallengeId, challengeId, StringComparison.Ordinal)) {
                return StatusCode(StatusCodes.Status409Conflict, new {
                    success = false,
                    message = "A newer verification code was requested. Please use that email instead."
                });
            }

            var cooldownKey = GetRegistrationCooldownCacheKey(pendingRegistration.Email);
            if (await distributedCache.GetStringAsync(cooldownKey, HttpContext.RequestAborted) != null) {
                return StatusCode(StatusCodes.Status429TooManyRequests, new {
                    success = false,
                    message = "Please wait for the resend timer before requesting another code."
                });
            }

            await distributedCache.SetStringAsync(
                cooldownKey,
                "1",
                new DistributedCacheEntryOptions { AbsoluteExpirationRelativeToNow = RegistrationCodeCooldown },
                HttpContext.RequestAborted);

            try {
                await emailService.SendVerificationEmailAsync(
                    pendingRegistration.Email,
                    pendingRegistration.Code,
                    HttpContext.RequestAborted);
            } catch (EmailDeliveryException exception) {
                _logger.LogError(exception, "Could not resend an account verification code.");
                return StatusCode(StatusCodes.Status502BadGateway, new {
                    success = false,
                    message = $"We couldn't resend the verification code. {exception.Message}"
                });
            }

            if (_environment.IsDevelopment()) {
                return Json(new {
                    success = true,
                    message = "We sent another verification code to your email.",
                    developmentCode = pendingRegistration.Code
                });
            }

            return Json(new {
                success = true,
                message = "We sent another verification code to your email."
            });
        }

        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> VerifyRegistrationCode(string? challengeId, string? code) {
            if (string.IsNullOrWhiteSpace(challengeId)
                || challengeId.Length != 64
                || !challengeId.All(Uri.IsHexDigit)) {
                return ShowRegistrationCode(
                    string.Empty,
                    string.Empty,
                    string.Empty,
                    "This verification request is invalid. Please register again.");
            }

            challengeId = challengeId.ToUpperInvariant();
            var pendingKey = GetPendingRegistrationCacheKey(challengeId);
            var pendingRegistration = await GetPendingRegistrationAsync(pendingKey);
            if (pendingRegistration == null || pendingRegistration.ExpiresAt <= DateTimeOffset.UtcNow) {
                return ShowRegistrationCode(
                    string.Empty,
                    string.Empty,
                    challengeId,
                    "This code has expired. Close this window and register again.");
            }

            var emailCacheKey = GetRegistrationEmailCacheKey(pendingRegistration.Email);
            var currentChallengeId = await distributedCache.GetStringAsync(emailCacheKey, HttpContext.RequestAborted);
            if (!string.Equals(currentChallengeId, challengeId, StringComparison.Ordinal)) {
                await distributedCache.RemoveAsync(pendingKey, HttpContext.RequestAborted);
                return ShowRegistrationCode(
                    pendingRegistration.Email,
                    pendingRegistration.UserName,
                    challengeId,
                    "A newer code was requested. Please use the latest email.");
            }

            var hasValidFormat = code is { Length: RegistrationCodeLength } && code.All(char.IsAsciiDigit);
            var providedCode = hasValidFormat ? code! : "0000";
            var expectedHash = SHA256.HashData(Encoding.ASCII.GetBytes(pendingRegistration.Code));
            var providedHash = SHA256.HashData(Encoding.ASCII.GetBytes(providedCode));
            var codeIsValid = hasValidFormat && CryptographicOperations.FixedTimeEquals(expectedHash, providedHash);
            if (!codeIsValid) {
                var attemptsRemaining = pendingRegistration.AttemptsRemaining - 1;
                if (attemptsRemaining <= 0) {
                    await distributedCache.RemoveAsync(pendingKey, HttpContext.RequestAborted);
                    await distributedCache.RemoveAsync(emailCacheKey, HttpContext.RequestAborted);
                    return ShowRegistrationCode(
                        pendingRegistration.Email,
                        pendingRegistration.UserName,
                        challengeId,
                        "Too many incorrect attempts. Close this window and register again.");
                }

                await StorePendingRegistrationAsync(
                    pendingKey,
                    pendingRegistration with { AttemptsRemaining = attemptsRemaining },
                    new DistributedCacheEntryOptions { AbsoluteExpiration = pendingRegistration.ExpiresAt });
                return ShowRegistrationCode(
                    pendingRegistration.Email,
                    pendingRegistration.UserName,
                    challengeId,
                    $"That code wasn't correct. You have {attemptsRemaining} attempts remaining.");
            }

            if (await userManager.FindByEmailAsync(pendingRegistration.Email) != null
                || await userManager.FindByNameAsync(pendingRegistration.UserName) != null) {
                await distributedCache.RemoveAsync(pendingKey, HttpContext.RequestAborted);
                await distributedCache.RemoveAsync(emailCacheKey, HttpContext.RequestAborted);
                return ShowRegistrationCode(
                    pendingRegistration.Email,
                    pendingRegistration.UserName,
                    challengeId,
                    "That email or username is already in use. Close this window and register with different details.");
            }

            var newUser = new User {
                UserName = pendingRegistration.UserName,
                Email = pendingRegistration.Email,
                EmailConfirmed = true,
                CoinCount = 0,
                AccountLevel = 1,
                XPForNextLevel = 100,
                CurrentXP = 0,
                FirstTimeLogin = false,
                ProfileAvatarColour = "#000000",
                PasswordHash = pendingRegistration.PasswordHash
            };
            var createResult = await userManager.CreateAsync(newUser);
            await distributedCache.RemoveAsync(pendingKey, HttpContext.RequestAborted);
            await distributedCache.RemoveAsync(emailCacheKey, HttpContext.RequestAborted);
            if (!createResult.Succeeded) {
                if (IsAjaxRequest()) {
                    return BadRequest(new {
                        message = string.Join(" ", createResult.Errors.Select(error => error.Description))
                    });
                }

                foreach (var error in createResult.Errors) {
                    ModelState.AddModelError("Register.UserName", error.Description);
                }
                ViewData["ActiveAuthView"] = "register";
                return View("Index", CreateAccountViewModel(pendingRegistration.Email, pendingRegistration.UserName));
            }

            _context.Aquariums.Add(new Aquarium {
                UserId = newUser.Id,
                MaxFish = 10,
                MaxObjects = 10,
                CurrentFish = 0,
                CurrentObjects = 0,
                CompletionPercentage = 0
            });
            await _context.SaveChangesAsync();
            await signInManager.SignInAsync(newUser, isPersistent: false);
            if (IsAjaxRequest()) {
                return Json(new {
                    success = true,
                    redirectUrl = Url.Action(nameof(Welcome), new { authTransition = true })
                });
            }

            return RedirectToAction(nameof(Welcome), new { authTransition = true });
        }

        private IActionResult ShowRegistrationCode(
            string email,
            string userName,
            string challengeId,
            string? errorMessage = null) {
            if (IsAjaxRequest()) {
                return BadRequest(new {
                    message = errorMessage ?? "The registration verification could not be completed."
                });
            }

            ModelState.Clear();
            ViewData["ActiveAuthView"] = "register";
            ViewData["ShowRegistrationCode"] = true;
            ViewData["RegistrationCodeChallengeId"] = challengeId;
            ViewData["RegistrationCodeEmail"] = email;
            ViewData["RegistrationCodeError"] = errorMessage;
            return View("Index", CreateAccountViewModel(email, userName));
        }

        private IActionResult RegistrationFailure(AccountViewModel model, int statusCode = StatusCodes.Status400BadRequest) {
            ViewData["ActiveAuthView"] = "register";
            if (IsAjaxRequest()) {
                var errors = ModelState
                    .Where(entry => entry.Value?.Errors.Count > 0)
                    .ToDictionary(
                        entry => entry.Key,
                        entry => entry.Value!.Errors.Select(error => error.ErrorMessage).ToArray());
                return StatusCode(statusCode, new { errors });
            }

            return View("Index", model);
        }

        private IActionResult LoginFailure(AccountViewModel model) {
            if (IsAjaxRequest()) {
                var errors = ModelState
                    .Where(entry => entry.Value?.Errors.Count > 0)
                    .ToDictionary(
                        entry => entry.Key,
                        entry => entry.Value!.Errors.Select(error => error.ErrorMessage).ToArray());
                return BadRequest(new { errors });
            }

            ViewData["ActiveAuthView"] = "login";
            return View("Index", model);
        }

        private bool IsAjaxRequest() {
            return string.Equals(
                Request.Headers["X-Requested-With"],
                "XMLHttpRequest",
                StringComparison.OrdinalIgnoreCase);
        }

        private static AccountViewModel CreateAccountViewModel(string email = "", string userName = "") {
            return new AccountViewModel {
                Register = new RegisterViewModel {
                    Email = email,
                    UserName = userName
                },
                Login = new LoginViewModel()
            };
        }

        private async System.Threading.Tasks.Task StorePendingRegistrationAsync(
            string cacheKey,
            PendingRegistration registration,
            DistributedCacheEntryOptions cacheOptions) {
            await StoreProtectedCacheItemAsync(cacheKey, registration, registrationCodeProtector, cacheOptions);
        }

        private async System.Threading.Tasks.Task<PendingRegistration?> GetPendingRegistrationAsync(string cacheKey) {
            return await GetProtectedCacheItemAsync<PendingRegistration>(
                cacheKey,
                registrationCodeProtector,
                "pending account registration");
        }

        private async System.Threading.Tasks.Task StorePendingEmailChangeAsync(
            string cacheKey,
            PendingEmailChange emailChange,
            DistributedCacheEntryOptions cacheOptions) {
            await StoreProtectedCacheItemAsync(cacheKey, emailChange, emailChangeCodeProtector, cacheOptions);
        }

        private async System.Threading.Tasks.Task<PendingEmailChange?> GetPendingEmailChangeAsync(string cacheKey) {
            return await GetProtectedCacheItemAsync<PendingEmailChange>(
                cacheKey,
                emailChangeCodeProtector,
                "pending email address change");
        }

        private async System.Threading.Tasks.Task StorePendingPasswordResetAsync(
            string cacheKey,
            PendingPasswordReset passwordReset,
            DistributedCacheEntryOptions cacheOptions) {
            await StoreProtectedCacheItemAsync(cacheKey, passwordReset, passwordResetCodeProtector, cacheOptions);
        }

        private async System.Threading.Tasks.Task<PendingPasswordReset?> GetPendingPasswordResetAsync(string cacheKey) {
            return await GetProtectedCacheItemAsync<PendingPasswordReset>(
                cacheKey,
                passwordResetCodeProtector,
                "pending password reset");
        }

        private async System.Threading.Tasks.Task StoreProtectedCacheItemAsync<T>(
            string cacheKey,
            T item,
            IDataProtector protector,
            DistributedCacheEntryOptions cacheOptions) {
            var serialized = JsonSerializer.Serialize(item);
            var protectedItem = protector.Protect(serialized);
            await distributedCache.SetStringAsync(
                cacheKey,
                protectedItem,
                cacheOptions,
                HttpContext.RequestAborted);
        }

        private async System.Threading.Tasks.Task<T?> GetProtectedCacheItemAsync<T>(
            string cacheKey,
            IDataProtector protector,
            string itemDescription) {
            var protectedItem = await distributedCache.GetStringAsync(cacheKey, HttpContext.RequestAborted);
            if (protectedItem == null) {
                return default;
            }

            try {
                var serialized = protector.Unprotect(protectedItem);
                return JsonSerializer.Deserialize<T>(serialized);
            } catch (CryptographicException exception) {
                _logger.LogError(exception, "Could not decrypt {CacheItemDescription}.", itemDescription);
                return default;
            } catch (JsonException exception) {
                _logger.LogError(exception, "Could not read {CacheItemDescription}.", itemDescription);
                return default;
            }
        }

        private IActionResult EmailChangeFailure(string message, int statusCode = StatusCodes.Status400BadRequest) {
            return StatusCode(statusCode, new {
                success = false,
                message
            });
        }

        private IActionResult PasswordChangeFailure(string message) {
            return StatusCode(StatusCodes.Status400BadRequest, new {
                success = false,
                message
            });
        }

        private IActionResult PasswordResetCodeView(string email, string challengeId, string statusMessage) {
            ModelState.Clear();
            return View("VerifyEmail", new VerifyEmailViewModel {
                Email = email,
                CodeSent = true,
                ChallengeId = challengeId,
                StatusMessage = statusMessage
            });
        }

        private static bool IsValidChallengeId(string? challengeId) {
            return challengeId is { Length: 64 } && challengeId.All(Uri.IsHexDigit);
        }

        private static string GetRegistrationEmailCacheKey(string email) {
            var normalizedEmail = email.Trim().ToUpperInvariant();
            var emailHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(normalizedEmail)));
            return $"registration-email:{emailHash}";
        }

        private static string GetRegistrationCooldownCacheKey(string email) {
            return $"registration-cooldown:{GetRegistrationEmailCacheKey(email)}";
        }

        private static string GetPendingRegistrationCacheKey(string challengeId) {
            return $"registration-pending:{challengeId}";
        }

        private static string GetPendingEmailChangeCacheKey(string challengeId) {
            return $"email-change-pending:{challengeId}";
        }

        private static string GetEmailChangeUserCacheKey(string userId) {
            return $"email-change-current:{userId}";
        }

        private static string GetEmailChangeCooldownCacheKey(string userId) {
            return $"email-change-cooldown:{userId}";
        }

        private static string GetPasswordResetEmailCacheKey(string email) {
            var normalizedEmail = email.Trim().ToUpperInvariant();
            var emailHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(normalizedEmail)));
            return $"password-reset-email:{emailHash}";
        }

        private static string GetPasswordResetCooldownCacheKey(string emailCacheKey) {
            return $"password-reset-cooldown:{emailCacheKey}";
        }

        private static string GetPasswordResetCurrentChallengeCacheKey(string emailCacheKey) {
            return $"password-reset-current:{emailCacheKey}";
        }

        private static string GetPendingPasswordResetCacheKey(string challengeId) {
            return $"password-reset-pending:{challengeId}";
        }

        private static string GetPasswordResetGrantCacheKey(string grantId) {
            return $"password-reset-grant:{grantId}";
        }

        private sealed record PendingRegistration(
            string Email,
            string UserName,
            string PasswordHash,
            string Code,
            int AttemptsRemaining,
            DateTimeOffset ExpiresAt);

        private sealed record PendingEmailChange(
            string UserId,
            string Email,
            string Code,
            int AttemptsRemaining,
            DateTimeOffset ExpiresAt);

        private sealed record PendingPasswordReset(
            string UserId,
            string EmailCacheKey,
            string Email,
            string Code,
            int AttemptsRemaining,
            DateTimeOffset ExpiresAt,
            bool CodeVerified = false,
            string? PasswordResetToken = null);

        [HttpPost]
        public async Task<IActionResult> Login(AccountViewModel model) {
            LoginViewModel user = model.Login;

            //Ensure That the Register Form Isn't Checked
            ModelState.Remove("Register.UserName");
            ModelState.Remove("Register.Email");
            ModelState.Remove("Register.Password");
            ModelState.Remove("Register.ConfirmPassword");

            if (!ModelState.IsValid) {
                return LoginFailure(model);
            }

            var foundUser = await userManager.FindByEmailAsync(user.EmailOrUserName);

            if (foundUser == null) {
                foundUser = await userManager.FindByNameAsync(user.EmailOrUserName);
            }

            if (foundUser == null) {
                ModelState.AddModelError("", "UserName/Email or Password is Incorrect");
                return LoginFailure(model);
            }

            var result = await signInManager.PasswordSignInAsync(foundUser.UserName, user.Password, user.RememberMe, false);

            if (result.Succeeded) {
                var aquariums = _context.Aquariums.Where(a => a.UserId == foundUser.Id).ToList();

                if (aquariums.Count() <= 0) {
                    var aquarium = new Aquarium {
                        UserId = foundUser.Id,
                        MaxFish = 10,
                        MaxObjects = 10,
                        CurrentFish = 0,
                        CurrentObjects = 0,
                        CompletionPercentage = 0
                    };

                    _context.Aquariums.Add(aquarium);
                    await _context.SaveChangesAsync();
                }

                var transitionToWelcome = !foundUser.FirstTimeLogin;
                var redirectUrl = transitionToWelcome
                    ? Url.Action(nameof(Welcome), new { authTransition = true })
                    : Url.Action("Index", "Home");
                if (IsAjaxRequest()) {
                    return Json(new {
                        success = true,
                        transitionToWelcome,
                        redirectUrl
                    });
                }

                return transitionToWelcome
                    ? RedirectToAction(nameof(Welcome), new { authTransition = true })
                    : RedirectToAction("Index", "Home");
            } else {
                ModelState.AddModelError("Login.Password", "Email or Password is Incorrect");
                return LoginFailure(model);
            }

        }

        public async Task<IActionResult> Welcome(bool setupRequired = false, bool authTransition = false) {
            if (User.Identity?.IsAuthenticated != true) {
                return RedirectToAction(nameof(Index));
            }

            var user = await userManager.GetUserAsync(User);
            if (user == null) {
                return Unauthorized();
            }

            if (user.FirstTimeLogin) {
                return RedirectToAction("Index", "Home");
            }

            ViewData["UserName"] = user.UserName;
            ViewData["SetupQuizRequired"] = setupRequired;
            ViewData["AuthTransitionArrival"] = authTransition;
            return View();
        }

        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> ChooseSetup(bool? setupQuiz) {
            if (User.Identity?.IsAuthenticated != true) {
                return Unauthorized();
            }

            if (setupQuiz == null) {
                return BadRequest("Choose whether to start the setup quiz.");
            }

            var user = await userManager.GetUserAsync(User);
            if (user == null) {
                return Unauthorized();
            }

            if (user.FirstTimeLogin) {
                return RedirectToAction("Index", "Home");
            }

            return RedirectToAction(nameof(SetupQuiz));
        }

        public async Task<IActionResult> SetupQuiz() {
            if (User.Identity?.IsAuthenticated != true) {
                return RedirectToAction(nameof(Index));
            }

            var user = await userManager.GetUserAsync(User);
            if (user == null) {
                return Unauthorized();
            }

            if (user.FirstTimeLogin) {
                return RedirectToAction("Index", "Home");
            }

            var orderedQuestions = await _context.Questions
                .AsNoTracking()
                .OrderBy(question => question.DisplayOrder)
                .ThenBy(question => question.QuestionId)
                .Take(30)
                .ToListAsync();
            var setupQuestions = orderedQuestions;

            if (setupQuestions.Count == 0) {
                return StatusCode(StatusCodes.Status500InternalServerError, "The setup quiz has no questions configured.");
            }

            var setupQuiz = await _context.Quizzes
                .FirstOrDefaultAsync(quiz => quiz.QuizTitle == Quiz.SetupQuizTitle);
            if (setupQuiz == null) {
                setupQuiz = new Quiz {
                    QuizTitle = Quiz.SetupQuizTitle,
                    CoinRewards = 5
                };
                _context.Quizzes.Add(setupQuiz);
                await _context.SaveChangesAsync();
            }

            await using var transaction = await _context.Database.BeginTransactionAsync();
            await _context.QuizQuestions
                .Where(answer => answer.UserId == user.Id && answer.QuizId == setupQuiz.QuizId)
                .ExecuteDeleteAsync();

            var userQuizQuestions = setupQuestions.Select(question => new QuizQuestion {
                QuizId = setupQuiz.QuizId,
                UserId = user.Id,
                QuestionId = question.QuestionId,
                AnswerValue = 0
            }).ToList();

            _context.QuizQuestions.AddRange(userQuizQuestions);
            await _context.SaveChangesAsync();
            userQuizQuestions = await _context.QuizQuestions
                .AsNoTracking()
                .Where(answer => answer.UserId == user.Id && answer.QuizId == setupQuiz.QuizId)
                .Include(answer => answer.Question)
                .OrderBy(answer => answer.Question!.DisplayOrder)
                .ThenBy(answer => answer.QuestionId)
                .ToListAsync();
            await transaction.CommitAsync();

            ViewData["SetupQuiz"] = true;
            return View("~/Views/Quiz/Question.cshtml", userQuizQuestions);
        }

        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> SkipSetupQuiz() {
            if (User.Identity?.IsAuthenticated != true) {
                return Unauthorized();
            }

            var user = await userManager.GetUserAsync(User);
            if (user == null) {
                return Unauthorized();
            }

            if (user.FirstTimeLogin) {
                return RedirectToAction("Index", "Home");
            }

            return RedirectToAction(nameof(SetupQuiz));
        }

        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> FinishSetupQuiz([FromForm] bool completed) {
            if (User.Identity?.IsAuthenticated != true) {
                return Unauthorized();
            }

            if (!completed) {
                return BadRequest("The setup quiz must be completed before results can be calculated.");
            }

            var user = await userManager.GetUserAsync(User);
            if (user == null) {
                return Unauthorized();
            }

            var setupQuiz = await _context.Quizzes
                .AsNoTracking()
                .SingleOrDefaultAsync(quiz => quiz.QuizTitle == Quiz.SetupQuizTitle);
            if (setupQuiz == null) {
                return StatusCode(StatusCodes.Status500InternalServerError, "The setup quiz is not configured.");
            }

            var quizQuestions = await _context.QuizQuestions
                .AsNoTracking()
                .Where(answer => answer.UserId == user.Id && answer.QuizId == setupQuiz.QuizId)
                .Include(answer => answer.Question)
                .ToListAsync();
            if (quizQuestions.Count == 0 || quizQuestions.Any(answer => answer.AnswerValue is < 1 or > 5 || answer.Question == null)) {
                return BadRequest("All setup quiz questions must be answered before results can be calculated.");
            }

            var categoryDefinitions = new (string Name, string[] Tags, Action<UserCategoryValues, int> SetValue)[] {
                ("Sleep", new[] { "Sleep" }, (values, score) => values.Sleep = score),
                ("Hydration", new[] { "Hydration" }, (values, score) => values.Hydration = score),
                ("Fitness", new[] { "Fitness" }, (values, score) => values.Fitness = score),
                ("Learning", new[] { "Learning" }, (values, score) => values.Learning = score),
                ("Organization", new[] { "Organization" }, (values, score) => values.Organization = score),
                ("Mood", new[] { "Mood" }, (values, score) => values.Mood = score),
                ("Nutrition", new[] { "Nutrition", "Nutrition" }, (values, score) => values.Nutrition = score),
                ("Social", new[] { "Social" }, (values, score) => values.Social = score),
                ("Productivity", new[] { "Productivity" }, (values, score) => values.Productivity = score),
                ("Finance", new[] { "Finance" }, (values, score) => values.Finance = score),
                ("Exploration", new[] { "Exploration" }, (values, score) => values.Exploration = score),
                ("Habit", new[] { "Habit" }, (values, score) => values.Habit = score),
                ("Hobby", new[] { "Hobby" }, (values, score) => values.Hobby = score),
                ("Wellness", new[] { "Wellness" }, (values, score) => values.Wellness = score),
                ("Creativity", new[] { "Creativity" }, (values, score) => values.Creativity = score)
            };
            var unknownCategories = quizQuestions
                .Select(answer => answer.Question!.CategoryTag.Trim())
                .Where(tag => !categoryDefinitions.Any(category => category.Tags.Contains(tag, StringComparer.OrdinalIgnoreCase)))
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToList();
            if (unknownCategories.Count > 0) {
                return StatusCode(StatusCodes.Status500InternalServerError, $"Unsupported setup quiz category: {string.Join(", ", unknownCategories)}.");
            }

            var userCategoryValues = await _context.UserCategoryValues
                .SingleOrDefaultAsync(values => values.UserId == user.Id);
            if (userCategoryValues == null) {
                userCategoryValues = new UserCategoryValues { UserId = user.Id };
                _context.UserCategoryValues.Add(userCategoryValues);
            }

            foreach (var category in categoryDefinitions) {
                var categoryAnswers = quizQuestions
                    .Where(answer => category.Tags.Contains(answer.Question!.CategoryTag.Trim(), StringComparer.OrdinalIgnoreCase))
                    .ToList();
                var percentage = categoryAnswers.Count == 0
                    ? 0
                    : (int)Math.Round(categoryAnswers.Sum(answer => answer.AnswerValue) * 100d / (5 * categoryAnswers.Count), MidpointRounding.AwayFromZero);

                category.SetValue(userCategoryValues, percentage);
            }

            await using var transaction = await _context.Database.BeginTransactionAsync();
            await _context.SaveChangesAsync();

            user.FirstTimeLogin = true;
            var updateResult = await userManager.UpdateAsync(user);
            if (!updateResult.Succeeded) {
                return BadRequest(string.Join(" ", updateResult.Errors.Select(error => error.Description)));
            }

            await transaction.CommitAsync();

            return RedirectToAction(nameof(MyInnerTide));
        }

        [HttpGet]
        [ResponseCache(Duration = 0, Location = ResponseCacheLocation.None, NoStore = true)]
        public async Task<IActionResult> MyInnerTide(string? from = null) {
            if (User.Identity?.IsAuthenticated != true) {
                return RedirectToAction(nameof(Index));
            }

            var user = await userManager.GetUserAsync(User);
            if (user == null) {
                return Unauthorized();
            }

            var values = await _context.UserCategoryValues
                .AsNoTracking()
                .SingleOrDefaultAsync(categoryValues => categoryValues.UserId == user.Id);
            if (values == null) {
                return NotFound("Complete the setup quiz before viewing your Inner Tide results.");
            }
            ViewData["IsMyInnerTidePage"] = true;
            ViewData["InnerTideReturnToQuiz"] = string.Equals(from, "quiz", StringComparison.OrdinalIgnoreCase);
            var changedCategory = TempData["InnerTideChangedCategory"] as string;
            var previousPercentage = TempData["InnerTidePreviousCategoryPercentage"] is int previous
                ? previous
                : (int?)null;

            var categories = new List<SetupQuizCategoryProgress> {
                new() { Name = "Sleep", Percentage = values.Sleep },
                new() { Name = "Hydration", Percentage = values.Hydration },
                new() { Name = "Fitness", Percentage = values.Fitness },
                new() { Name = "Learning", Percentage = values.Learning },
                new() { Name = "Organization", Percentage = values.Organization },
                new() { Name = "Mood", Percentage = values.Mood },
                new() { Name = "Nutrition", Percentage = values.Nutrition },
                new() { Name = "Social", Percentage = values.Social },
                new() { Name = "Productivity", Percentage = values.Productivity },
                new() { Name = "Finance", Percentage = values.Finance },
                new() { Name = "Exploration", Percentage = values.Exploration },
                new() { Name = "Habit", Percentage = values.Habit },
                new() { Name = "Hobby", Percentage = values.Hobby },
                new() { Name = "Wellness", Percentage = values.Wellness },
                new() { Name = "Creativity", Percentage = values.Creativity }
            };

            return View("SetupQuizResults", new SetupQuizResultsViewModel {
                Categories = categories,
                StrongestCategory = categories.OrderByDescending(category => category.Percentage).First().Name,
                FocusCategory = categories.OrderBy(category => category.Percentage).First().Name,
                ChangedCategory = changedCategory,
                PreviousCategoryPercentage = previousPercentage
            });
        }

        public async Task<IActionResult> Logout() {
            await signInManager.SignOutAsync();
            return RedirectToAction(nameof(Index), new { resetAudioVolumes = "true" });
        }

        public IActionResult VerifyEmail() {
            return View("VerifyEmail", new VerifyEmailViewModel());
        }

        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> VerifyEmail(VerifyEmailViewModel model) {
            model.Email = string.IsNullOrWhiteSpace(model.Email) ? "" : model.Email.Trim();
            if (!ModelState.IsValid) {
                return View("VerifyEmail", model);
            }

            var email = model.Email;
            var emailCacheKey = GetPasswordResetEmailCacheKey(email);
            var cooldownKey = GetPasswordResetCooldownCacheKey(emailCacheKey);
            var currentChallengeKey = GetPasswordResetCurrentChallengeCacheKey(emailCacheKey);
            var currentChallengeId = await distributedCache.GetStringAsync(
                currentChallengeKey,
                HttpContext.RequestAborted);

            if (await distributedCache.GetStringAsync(cooldownKey, HttpContext.RequestAborted) != null) {
                var existingChallenge = IsValidChallengeId(currentChallengeId)
                    ? await GetPendingPasswordResetAsync(GetPendingPasswordResetCacheKey(currentChallengeId!.ToUpperInvariant()))
                    : null;
                var activeChallengeId = existingChallenge is { CodeVerified: false }
                    && existingChallenge.ExpiresAt > DateTimeOffset.UtcNow
                    ? currentChallengeId!
                    : Convert.ToHexString(RandomNumberGenerator.GetBytes(32));

                return PasswordResetCodeView(
                    email,
                    activeChallengeId,
                    "If an account exists for this email, a verification code has been sent.");
            }

            var user = await userManager.FindByEmailAsync(email);
            var challengeId = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
            var expiresAt = DateTimeOffset.UtcNow.Add(RegistrationCodeLifetime);
            var cacheOptions = new DistributedCacheEntryOptions { AbsoluteExpiration = expiresAt };
            await distributedCache.SetStringAsync(
                cooldownKey,
                "1",
                new DistributedCacheEntryOptions { AbsoluteExpirationRelativeToNow = RegistrationCodeCooldown },
                HttpContext.RequestAborted);

            if (user == null) {
                return PasswordResetCodeView(
                    email,
                    challengeId,
                    "If an account exists for this email, a verification code has been sent.");
            }

            var pendingPasswordReset = new PendingPasswordReset(
                user.Id,
                emailCacheKey,
                user.Email ?? email,
                EmailService.GenerateVerificationCode(),
                RegistrationCodeMaxAttempts,
                expiresAt);
            var pendingKey = GetPendingPasswordResetCacheKey(challengeId);
            await StorePendingPasswordResetAsync(pendingKey, pendingPasswordReset, cacheOptions);
            await distributedCache.SetStringAsync(
                currentChallengeKey,
                challengeId,
                cacheOptions,
                HttpContext.RequestAborted);

            try {
                await emailService.SendVerificationEmailAsync(
                    user.Email ?? email,
                    pendingPasswordReset.Code,
                    HttpContext.RequestAborted);
            } catch (EmailDeliveryException exception) {
                _logger.LogError(exception, "Could not send a password reset verification code.");
                await distributedCache.RemoveAsync(pendingKey, HttpContext.RequestAborted);
                await distributedCache.RemoveAsync(currentChallengeKey, HttpContext.RequestAborted);
                await distributedCache.RemoveAsync(cooldownKey, HttpContext.RequestAborted);
                return View("VerifyEmail", new VerifyEmailViewModel {
                    Email = email,
                    StatusMessage = "We couldn't send a verification code. Please try again."
                });
            }

            return PasswordResetCodeView(
                email,
                challengeId,
                "If an account exists for this email, a verification code has been sent.");
        }

        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> VerifyEmailCode(string? challengeId, string? code) {
            if (!IsValidChallengeId(challengeId)) {
                return PasswordResetCodeView(
                    "",
                    challengeId ?? "",
                    "This verification request is invalid or expired. Start again to request a new code.");
            }

            challengeId = challengeId!.ToUpperInvariant();
            var pendingKey = GetPendingPasswordResetCacheKey(challengeId);
            var pendingPasswordReset = await GetPendingPasswordResetAsync(pendingKey);
            if (pendingPasswordReset == null || pendingPasswordReset.ExpiresAt <= DateTimeOffset.UtcNow) {
                return PasswordResetCodeView(
                    "",
                    challengeId,
                    "This verification code has expired. Start again to request a new code.");
            }

            var currentChallengeId = await distributedCache.GetStringAsync(
                GetPasswordResetCurrentChallengeCacheKey(pendingPasswordReset.EmailCacheKey),
                HttpContext.RequestAborted);
            if (!string.Equals(currentChallengeId, challengeId, StringComparison.Ordinal)) {
                return PasswordResetCodeView(
                    "",
                    challengeId,
                    "A newer verification code was requested. Start again to continue.");
            }

            if (pendingPasswordReset.CodeVerified) {
                return PasswordResetCodeView(
                    pendingPasswordReset.Email,
                    challengeId,
                    "This verification code has already been used. Start again to request a new code.");
            }

            var hasValidFormat = code is { Length: RegistrationCodeLength } && code.All(char.IsAsciiDigit);
            var providedCode = hasValidFormat ? code! : "0000";
            var expectedHash = SHA256.HashData(Encoding.ASCII.GetBytes(pendingPasswordReset.Code));
            var providedHash = SHA256.HashData(Encoding.ASCII.GetBytes(providedCode));
            var codeIsValid = hasValidFormat && CryptographicOperations.FixedTimeEquals(expectedHash, providedHash);
            if (!codeIsValid) {
                var attemptsRemaining = pendingPasswordReset.AttemptsRemaining - 1;
                if (attemptsRemaining <= 0) {
                    await distributedCache.RemoveAsync(pendingKey, HttpContext.RequestAborted);
                    await distributedCache.RemoveAsync(
                        GetPasswordResetCurrentChallengeCacheKey(pendingPasswordReset.EmailCacheKey),
                        HttpContext.RequestAborted);
                    return PasswordResetCodeView(
                        pendingPasswordReset.Email,
                        challengeId,
                        "Too many incorrect attempts. Start again to request a new code.");
                }

                await StorePendingPasswordResetAsync(
                    pendingKey,
                    pendingPasswordReset with { AttemptsRemaining = attemptsRemaining },
                    new DistributedCacheEntryOptions { AbsoluteExpiration = pendingPasswordReset.ExpiresAt });
                return PasswordResetCodeView(
                    pendingPasswordReset.Email,
                    challengeId,
                    $"That code wasn't correct. You have {attemptsRemaining} attempts remaining.");
            }

            var user = await userManager.FindByIdAsync(pendingPasswordReset.UserId);
            if (user == null
                || !string.Equals(
                    GetPasswordResetEmailCacheKey(user.Email ?? ""),
                    pendingPasswordReset.EmailCacheKey,
                    StringComparison.Ordinal)) {
                await distributedCache.RemoveAsync(pendingKey, HttpContext.RequestAborted);
                return PasswordResetCodeView(
                    pendingPasswordReset.Email,
                    challengeId,
                    "This verification request is invalid or expired. Start again to request a new code.");
            }

            var resetToken = await userManager.GeneratePasswordResetTokenAsync(user);
            var resetGrantId = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
            await StorePendingPasswordResetAsync(
                GetPasswordResetGrantCacheKey(resetGrantId),
                pendingPasswordReset with {
                    Code = "",
                    CodeVerified = true,
                    PasswordResetToken = resetToken
                },
                new DistributedCacheEntryOptions { AbsoluteExpiration = pendingPasswordReset.ExpiresAt });
            await distributedCache.RemoveAsync(pendingKey, HttpContext.RequestAborted);
            await distributedCache.RemoveAsync(
                GetPasswordResetCurrentChallengeCacheKey(pendingPasswordReset.EmailCacheKey),
                HttpContext.RequestAborted);
            return View("ChangePassword", new ChangePasswordViewModel {
                ResetChallengeId = resetGrantId
            });
        }

        [HttpGet]
        public IActionResult ChangePassword() {
            return RedirectToAction(nameof(VerifyEmail));
        }

        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> ChangePassword(ChangePasswordViewModel model) {
            if (!IsValidChallengeId(model.ResetChallengeId)) {
                return RedirectToAction(nameof(VerifyEmail));
            }

            model.ResetChallengeId = model.ResetChallengeId.ToUpperInvariant();
            var pendingKey = GetPasswordResetGrantCacheKey(model.ResetChallengeId);
            var pendingPasswordReset = await GetPendingPasswordResetAsync(pendingKey);
            if (pendingPasswordReset == null
                || pendingPasswordReset.ExpiresAt <= DateTimeOffset.UtcNow
                || !pendingPasswordReset.CodeVerified
                || string.IsNullOrEmpty(pendingPasswordReset.PasswordResetToken)) {
                return RedirectToAction(nameof(VerifyEmail));
            }

            if (!ModelState.IsValid) {
                return View(model);
            }

            var user = await userManager.FindByIdAsync(pendingPasswordReset.UserId);
            if (user == null
                || !string.Equals(
                    GetPasswordResetEmailCacheKey(user.Email ?? ""),
                    pendingPasswordReset.EmailCacheKey,
                    StringComparison.Ordinal)) {
                return RedirectToAction(nameof(VerifyEmail));
            }

            var result = await userManager.ResetPasswordAsync(
                user,
                pendingPasswordReset.PasswordResetToken,
                model.NewPassword);
            if (!result.Succeeded) {
                foreach (var error in result.Errors) {
                    ModelState.AddModelError(nameof(model.NewPassword), error.Description);
                }
                return View(model);
            }

            await distributedCache.RemoveAsync(pendingKey, HttpContext.RequestAborted);
            await distributedCache.RemoveAsync(
                GetPasswordResetCurrentChallengeCacheKey(pendingPasswordReset.EmailCacheKey),
                HttpContext.RequestAborted);
            await distributedCache.RemoveAsync(
                GetPasswordResetCooldownCacheKey(pendingPasswordReset.EmailCacheKey),
                HttpContext.RequestAborted);
            TempData["PasswordResetMessage"] = "Your password has been reset. You can now sign in.";
            return RedirectToAction(nameof(Index), new { skipStartupVideo = true });
        }

        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> UpdateAccountSettings(AccountSettingsViewModel model) {
            var user = await userManager.GetUserAsync(User);
            if (user == null) {
                return Unauthorized();
            }

            model.NewUserName = string.IsNullOrWhiteSpace(model.NewUserName) ? null : model.NewUserName.Trim();
            model.NewEmail = string.IsNullOrWhiteSpace(model.NewEmail) ? null : model.NewEmail.Trim();

            if (!ModelState.IsValid) {
                return AccountSettingsFailure(string.Join(" ", ModelState.Values
                    .SelectMany(value => value.Errors)
                    .Select(error => error.ErrorMessage)));
            }

            if (model.NewEmail != null) {
                return AccountSettingsFailure("Email address changes must be verified with a code.");
            }

            var changesUserName = model.NewUserName != null && model.NewUserName != user.UserName;

            if (!changesUserName) {
                return AccountSettingsFailure("Enter a new username.");
            }

            if (!await userManager.CheckPasswordAsync(user, model.CurrentPassword)) {
                return AccountSettingsFailure("Your current password is incorrect.");
            }

            if (changesUserName) {
                var existingUser = await userManager.FindByNameAsync(model.NewUserName!);
                if (existingUser != null && existingUser.Id != user.Id) {
                    return AccountSettingsFailure("That username is already in use.");
                }
            }

            user.UserName = model.NewUserName;
            var updateResult = await userManager.UpdateAsync(user);
            if (!updateResult.Succeeded) {
                return AccountSettingsFailure(string.Join(" ", updateResult.Errors.Select(error => error.Description)));
            }

            await signInManager.RefreshSignInAsync(user);
            TempData["AccountSettingsMessage"] = "Your account settings were updated.";
            TempData["AccountSettingsMessageType"] = "success";
            return RedirectToAction("Index", "Home");
        }

        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> UpdateAccountPassword(AccountPasswordChangeViewModel model) {
            var user = await userManager.GetUserAsync(User);
            if (user == null) {
                return Unauthorized();
            }

            if (!ModelState.IsValid) {
                return PasswordChangeFailure(string.Join(" ", ModelState.Values
                    .SelectMany(value => value.Errors)
                    .Select(error => error.ErrorMessage)));
            }

            var changeResult = await userManager.ChangePasswordAsync(
                user,
                model.CurrentPassword,
                model.NewPassword);
            if (!changeResult.Succeeded) {
                return PasswordChangeFailure(string.Join(" ", changeResult.Errors.Select(error => error.Description)));
            }

            await signInManager.RefreshSignInAsync(user);
            return Json(new {
                success = true,
                message = "Your password has been updated."
            });
        }

        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> RequestEmailChangeCode(AccountSettingsViewModel model) {
            var user = await userManager.GetUserAsync(User);
            if (user == null) {
                return Unauthorized();
            }

            model.NewEmail = string.IsNullOrWhiteSpace(model.NewEmail) ? null : model.NewEmail.Trim();
            if (!ModelState.IsValid || string.IsNullOrEmpty(model.NewEmail)) {
                var validationMessage = string.Join(" ", ModelState.Values
                    .SelectMany(value => value.Errors)
                    .Select(error => error.ErrorMessage));
                return EmailChangeFailure(
                    string.IsNullOrWhiteSpace(validationMessage) ? "Enter a valid new email address." : validationMessage);
            }

            if (!await userManager.CheckPasswordAsync(user, model.CurrentPassword)) {
                return EmailChangeFailure("Your password is incorrect.");
            }

            if (string.Equals(model.NewEmail, user.Email, StringComparison.OrdinalIgnoreCase)) {
                return EmailChangeFailure("That is already your current email address.");
            }

            if (await userManager.FindByEmailAsync(model.NewEmail) != null) {
                return EmailChangeFailure("That email address is already in use.");
            }

            var cooldownKey = GetEmailChangeCooldownCacheKey(user.Id);
            if (await distributedCache.GetStringAsync(cooldownKey, HttpContext.RequestAborted) != null) {
                return EmailChangeFailure("Please wait 30 seconds before requesting another code.", StatusCodes.Status429TooManyRequests);
            }

            var challengeId = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
            var pendingEmailChange = new PendingEmailChange(
                user.Id,
                model.NewEmail,
                EmailService.GenerateVerificationCode(),
                RegistrationCodeMaxAttempts,
                DateTimeOffset.UtcNow.Add(RegistrationCodeLifetime));
            var cacheOptions = new DistributedCacheEntryOptions {
                AbsoluteExpiration = pendingEmailChange.ExpiresAt
            };
            var pendingKey = GetPendingEmailChangeCacheKey(challengeId);
            var userChallengeKey = GetEmailChangeUserCacheKey(user.Id);
            await StorePendingEmailChangeAsync(pendingKey, pendingEmailChange, cacheOptions);
            await distributedCache.SetStringAsync(userChallengeKey, challengeId, cacheOptions, HttpContext.RequestAborted);
            await distributedCache.SetStringAsync(
                cooldownKey,
                "1",
                new DistributedCacheEntryOptions { AbsoluteExpirationRelativeToNow = RegistrationCodeCooldown },
                HttpContext.RequestAborted);

            try {
                await emailService.SendVerificationEmailAsync(
                    pendingEmailChange.Email,
                    pendingEmailChange.Code,
                    HttpContext.RequestAborted);
            } catch (EmailDeliveryException exception) {
                _logger.LogError(exception, "Could not send an email address verification code.");
                await distributedCache.RemoveAsync(pendingKey, HttpContext.RequestAborted);
                await distributedCache.RemoveAsync(userChallengeKey, HttpContext.RequestAborted);
                await distributedCache.RemoveAsync(cooldownKey, HttpContext.RequestAborted);
                return EmailChangeFailure(
                    $"We couldn't send a verification code. {exception.Message}",
                    StatusCodes.Status502BadGateway);
            }

            return Json(new {
                success = true,
                email = pendingEmailChange.Email,
                challengeId
            });
        }

        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> ResendEmailChangeCode(string? challengeId) {
            var user = await userManager.GetUserAsync(User);
            if (user == null) {
                return Unauthorized();
            }

            if (!IsValidChallengeId(challengeId)) {
                return EmailChangeFailure("This verification request is invalid. Please try changing your email again.", StatusCodes.Status400BadRequest);
            }

            challengeId = challengeId!.ToUpperInvariant();
            var pendingKey = GetPendingEmailChangeCacheKey(challengeId);
            var pendingEmailChange = await GetPendingEmailChangeAsync(pendingKey);
            if (pendingEmailChange == null || pendingEmailChange.ExpiresAt <= DateTimeOffset.UtcNow) {
                return EmailChangeFailure("This verification code has expired. Please request a new code.", StatusCodes.Status410Gone);
            }

            var userChallengeKey = GetEmailChangeUserCacheKey(user.Id);
            var currentChallengeId = await distributedCache.GetStringAsync(userChallengeKey, HttpContext.RequestAborted);
            if (pendingEmailChange.UserId != user.Id
                || !string.Equals(currentChallengeId, challengeId, StringComparison.Ordinal)) {
                return EmailChangeFailure("A newer code was requested. Please use that email instead.", StatusCodes.Status409Conflict);
            }

            var cooldownKey = GetEmailChangeCooldownCacheKey(user.Id);
            if (await distributedCache.GetStringAsync(cooldownKey, HttpContext.RequestAborted) != null) {
                return EmailChangeFailure("Please wait for the resend timer before requesting another code.", StatusCodes.Status429TooManyRequests);
            }

            await distributedCache.SetStringAsync(
                cooldownKey,
                "1",
                new DistributedCacheEntryOptions { AbsoluteExpirationRelativeToNow = RegistrationCodeCooldown },
                HttpContext.RequestAborted);

            try {
                await emailService.SendVerificationEmailAsync(
                    pendingEmailChange.Email,
                    pendingEmailChange.Code,
                    HttpContext.RequestAborted);
            } catch (EmailDeliveryException exception) {
                _logger.LogError(exception, "Could not resend an email address verification code.");
                await distributedCache.RemoveAsync(cooldownKey, HttpContext.RequestAborted);
                return EmailChangeFailure(
                    $"We couldn't resend the verification code. {exception.Message}",
                    StatusCodes.Status502BadGateway);
            }

            return Json(new {
                success = true,
                message = "We sent another verification code to your new email address."
            });
        }

        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> VerifyEmailChangeCode(string? challengeId, string? code) {
            var user = await userManager.GetUserAsync(User);
            if (user == null) {
                return Unauthorized();
            }

            if (!IsValidChallengeId(challengeId)) {
                return EmailChangeFailure("This verification request is invalid. Please try changing your email again.", StatusCodes.Status400BadRequest);
            }

            challengeId = challengeId!.ToUpperInvariant();
            var pendingKey = GetPendingEmailChangeCacheKey(challengeId);
            var pendingEmailChange = await GetPendingEmailChangeAsync(pendingKey);
            if (pendingEmailChange == null || pendingEmailChange.ExpiresAt <= DateTimeOffset.UtcNow) {
                return EmailChangeFailure("This verification code has expired. Request a new code to continue.", StatusCodes.Status410Gone);
            }

            var userChallengeKey = GetEmailChangeUserCacheKey(user.Id);
            var currentChallengeId = await distributedCache.GetStringAsync(userChallengeKey, HttpContext.RequestAborted);
            if (pendingEmailChange.UserId != user.Id
                || !string.Equals(currentChallengeId, challengeId, StringComparison.Ordinal)) {
                return EmailChangeFailure("A newer code was requested. Please use that email instead.", StatusCodes.Status409Conflict);
            }

            var hasValidFormat = code is { Length: RegistrationCodeLength } && code.All(char.IsAsciiDigit);
            var providedCode = hasValidFormat ? code! : "0000";
            var expectedHash = SHA256.HashData(Encoding.ASCII.GetBytes(pendingEmailChange.Code));
            var providedHash = SHA256.HashData(Encoding.ASCII.GetBytes(providedCode));
            var codeIsValid = hasValidFormat && CryptographicOperations.FixedTimeEquals(expectedHash, providedHash);
            if (!codeIsValid) {
                var attemptsRemaining = pendingEmailChange.AttemptsRemaining - 1;
                if (attemptsRemaining <= 0) {
                    await distributedCache.RemoveAsync(pendingKey, HttpContext.RequestAborted);
                    await distributedCache.RemoveAsync(userChallengeKey, HttpContext.RequestAborted);
                    return EmailChangeFailure("Too many incorrect attempts. Request a new code to continue.", StatusCodes.Status429TooManyRequests);
                }

                await StorePendingEmailChangeAsync(
                    pendingKey,
                    pendingEmailChange with { AttemptsRemaining = attemptsRemaining },
                    new DistributedCacheEntryOptions { AbsoluteExpiration = pendingEmailChange.ExpiresAt });
                return EmailChangeFailure($"That code wasn't correct. You have {attemptsRemaining} attempts remaining.");
            }

            var existingUser = await userManager.FindByEmailAsync(pendingEmailChange.Email);
            if (existingUser != null && existingUser.Id != user.Id) {
                await distributedCache.RemoveAsync(pendingKey, HttpContext.RequestAborted);
                await distributedCache.RemoveAsync(userChallengeKey, HttpContext.RequestAborted);
                return EmailChangeFailure("That email address is already in use.", StatusCodes.Status409Conflict);
            }

            user.Email = pendingEmailChange.Email;
            user.EmailConfirmed = true;
            var updateResult = await userManager.UpdateAsync(user);
            if (!updateResult.Succeeded) {
                return EmailChangeFailure(string.Join(" ", updateResult.Errors.Select(error => error.Description)), StatusCodes.Status409Conflict);
            }

            await signInManager.RefreshSignInAsync(user);
            await distributedCache.RemoveAsync(pendingKey, HttpContext.RequestAborted);
            await distributedCache.RemoveAsync(userChallengeKey, HttpContext.RequestAborted);
            return Json(new {
                success = true,
                email = user.Email,
                message = "Your email address has been verified and updated."
            });
        }

        [HttpGet]
        public async Task<IActionResult> GetProfileAvatarOptions() {
            var user = await userManager.GetUserAsync(User);
            if (user == null) {
                return Unauthorized();
            }

            var ownedFishIds = await _context.UserFish
                .AsNoTracking()
                .Where(fish => fish.UserId == user.Id)
                .Select(fish => fish.FishId)
                .Distinct()
                .ToListAsync();
            var ownedItemIds = await _context.UserItems
                .AsNoTracking()
                .Where(item => item.UserId == user.Id)
                .Select(item => item.ItemId)
                .Distinct()
                .ToListAsync();

            try {
                var options = new List<ProfileAvatarOptionViewModel>();
                var unlockAllRewards = _levelRewardUnlockSettings.UnlockAllRewards;
                var hasLevelLockedFish = !unlockAllRewards && LevelRewardCatalog.GetAllRewards()
                    .Any(reward => reward.FishSpecies != null && user.AccountLevel < reward.Level);
                if (ownedFishIds.Count > 0 || hasLevelLockedFish) {
                    var fishCatalog = await GetCatalogListAsync<Fish>("fish");
                    foreach (var fish in fishCatalog) {
                        var isOwned = ownedFishIds.Contains(fish.FishId);
                        var requiredLevel = LevelRewardCatalog.GetRequiredLevelForFish(fish.Species);
                        var isLocked = !isOwned
                            && !unlockAllRewards
                            && requiredLevel.HasValue
                            && user.AccountLevel < requiredLevel.Value;
                        if (!isOwned && !isLocked) {
                            continue;
                        }

                        options.Add(new ProfileAvatarOptionViewModel {
                            Type = "fish",
                            ItemId = fish.FishId,
                            Name = fish.Species,
                            Sprite = fish.Sprite,
                            IsLocked = isLocked,
                            RequiredLevel = requiredLevel
                        });
                    }
                }

                var objectStoreLocked = !unlockAllRewards
                    && user.AccountLevel < LevelRewardCatalog.ObjectStoreUnlockLevel;
                if (ownedItemIds.Count > 0 || objectStoreLocked) {
                    var itemCatalog = await GetCatalogListAsync<Item>("item");
                    foreach (var item in itemCatalog) {
                        var isOwned = ownedItemIds.Contains(item.ItemId);
                        var isLocked = !isOwned && objectStoreLocked;
                        if (!isOwned && !isLocked) {
                            continue;
                        }

                        options.Add(new ProfileAvatarOptionViewModel {
                            Type = "object",
                            ItemId = item.ItemId,
                            Name = item.Name,
                            Sprite = item.Sprite,
                            IsLocked = isLocked,
                            RequiredLevel = isLocked ? LevelRewardCatalog.ObjectStoreUnlockLevel : null
                        });
                    }
                }

                return Json(options.OrderBy(option => option.Name, StringComparer.OrdinalIgnoreCase));
            } catch (Exception ex) {
                _logger.LogError(ex, "Could not load profile avatar options for user {UserId}.", user.Id);
                return StatusCode(StatusCodes.Status502BadGateway, "Could not load your unlocked fish and objects.");
            }
        }

        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> UpdateProfileAvatar([FromForm] ProfileAvatarViewModel model) {
            var user = await userManager.GetUserAsync(User);
            if (user == null) {
                return Unauthorized();
            }

            var itemType = model.ItemType?.Trim().ToLowerInvariant();
            var itemId = model.ItemId?.Trim();
            if (string.IsNullOrEmpty(itemType) && string.IsNullOrEmpty(itemId)) {
                user.ProfileAvatarType = string.Empty;
                user.ProfileAvatarItemId = string.Empty;
                user.ProfileAvatarSprite = string.Empty;
                user.ProfileAvatarName = string.Empty;
                user.ProfileAvatarColour = "#000000";
                return await SaveProfileAvatarAsync(user);
            }

            if (itemType is not ("fish" or "object")
                || string.IsNullOrWhiteSpace(itemId)
                || itemId.Length > 128
                || !ProfileAvatarColours.IsValidHexColor(model.BackgroundColor)) {
                return BadRequest("Choose an unlocked fish or object and a valid background color.");
            }

            var isOwned = itemType == "fish"
                ? await _context.UserFish.AnyAsync(fish => fish.UserId == user.Id && fish.FishId == itemId)
                : await _context.UserItems.AnyAsync(item => item.UserId == user.Id && item.ItemId == itemId);
            if (!isOwned) {
                return NotFound("That fish or object is not in your collection.");
            }

            try {
                string sprite;
                string name;
                if (itemType == "fish") {
                    var fish = await GetCatalogItemAsync<Fish>("fish", itemId);
                    if (fish == null || string.IsNullOrWhiteSpace(fish.Sprite) || string.IsNullOrWhiteSpace(fish.Species)) {
                        return NotFound("That fish is no longer available.");
                    }

                    sprite = fish.Sprite;
                    name = fish.Species;
                } else {
                    var item = await GetCatalogItemAsync<Item>("item", itemId);
                    if (item == null || string.IsNullOrWhiteSpace(item.Sprite) || string.IsNullOrWhiteSpace(item.Name)) {
                        return NotFound("That object is no longer available.");
                    }

                    sprite = item.Sprite;
                    name = item.Name;
                }

                user.ProfileAvatarType = itemType;
                user.ProfileAvatarItemId = itemId;
                user.ProfileAvatarSprite = sprite;
                user.ProfileAvatarName = name;
                user.ProfileAvatarColour = model.BackgroundColor!.ToUpperInvariant();
                return await SaveProfileAvatarAsync(user);
            } catch (Exception ex) {
                _logger.LogError(ex, "Could not update the profile avatar for user {UserId}.", user.Id);
                return StatusCode(StatusCodes.Status502BadGateway, "Could not verify the selected fish or object.");
            }
        }

        private async Task<IActionResult> SaveProfileAvatarAsync(User user) {
            var updateResult = await userManager.UpdateAsync(user);
            if (!updateResult.Succeeded) {
                return Conflict(string.Join(" ", updateResult.Errors.Select(error => error.Description)));
            }

            var sprite = string.IsNullOrWhiteSpace(user.ProfileAvatarSprite)
                ? Url.Content("~/img/placeholder.webp")
                : user.ProfileAvatarSprite;
            var color = user.ProfileAvatarColour;
            return Json(new {
                success = true,
                type = user.ProfileAvatarType,
                itemId = user.ProfileAvatarItemId,
                sprite,
                name = string.IsNullOrWhiteSpace(user.ProfileAvatarName)
                    ? "Default profile image"
                    : user.ProfileAvatarName,
                color,
                darkenedColor = ProfileAvatarColours.IsValidHexColor(color)
                    ? ProfileAvatarColours.Darken(color)
                    : null
            });
        }

        private async Task<List<T>> GetCatalogListAsync<T>(string collection) {
            using var response = await _httpClient.GetAsync($"https://innertideapi.vercel.app/api/v1/{collection}");
            response.EnsureSuccessStatusCode();
            return await response.Content.ReadFromJsonAsync<List<T>>()
                ?? throw new JsonException($"The {collection} catalog returned no data.");
        }

        private async Task<T?> GetCatalogItemAsync<T>(string collection, string itemId) where T : class {
            using var response = await _httpClient.GetAsync(
                $"https://innertideapi.vercel.app/api/v1/{collection}/{Uri.EscapeDataString(itemId)}");
            if (response.StatusCode == System.Net.HttpStatusCode.NotFound) {
                return null;
            }

            response.EnsureSuccessStatusCode();
            return await response.Content.ReadFromJsonAsync<T>();
        }

        [HttpGet]
        public async Task<IActionResult> ExportUserData() {
            if (User.Identity?.IsAuthenticated != true) {
                return Unauthorized();
            }

            var user = await userManager.GetUserAsync(User);
            if (user == null) {
                return Unauthorized();
            }

            var userId = user.Id;
            var export = new {
                exportedAtUtc = DateTime.UtcNow,
                account = new {
                    user.Id,
                    user.UserName,
                    user.Email,
                    user.PhoneNumber,
                    user.AccountLevel,
                    user.CurrentXP,
                    user.XPForNextLevel,
                    user.CoinCount,
                    user.FirstTimeLogin,
                    user.DailyTaskRegenerationCount,
                    user.DailyLastFreeTaskRefreshAt,
                    user.WeeklyTaskRegenerationCount,
                    user.WeeklyLastFreeTaskRefreshAt,
                    user.MonthlyTaskRegenerationCount,
                    user.MonthlyLastFreeTaskRefreshAt,
                    user.ProfileAvatarType,
                    user.ProfileAvatarItemId,
                    user.ProfileAvatarSprite,
                    user.ProfileAvatarName,
                    user.ProfileAvatarColour
                },
                journals = await _context.Journals
                    .AsNoTracking()
                    .Where(journal => journal.UserId == userId)
                    .Select(journal => new {
                        journal.JournalId,
                        journal.JournalTitle,
                        journal.JournalContent,
                        journal.JournalCreation
                    })
                    .ToListAsync(),
                aquariums = await _context.Aquariums
                    .AsNoTracking()
                    .Where(aquarium => aquarium.UserId == userId)
                    .Select(aquarium => new {
                        aquarium.AquariumId,
                        aquarium.MaxFish,
                        aquarium.MaxObjects,
                        aquarium.CurrentFish,
                        aquarium.CurrentObjects,
                        aquarium.CompletionPercentage
                    })
                    .ToListAsync(),
                fish = await _context.UserFish
                    .AsNoTracking()
                    .Where(fish => fish.UserId == userId)
                    .Select(fish => new {
                        fish.UserFishId,
                        fish.FishId,
                        fish.AquariumId,
                        fish.IsInAquarium,
                        fish.xCord,
                        fish.yCord
                    })
                    .ToListAsync(),
                items = await _context.UserItems
                    .AsNoTracking()
                    .Where(item => item.UserId == userId)
                    .Select(item => new {
                        item.UserItemId,
                        item.ItemId,
                        item.IsInAquarium
                    })
                    .ToListAsync(),
                tasks = await _context.UserTasks
                    .AsNoTracking()
                    .Where(task => task.UserId == userId)
                    .Select(task => new {
                        task.UserTaskId,
                        task.AssignedAt,
                        task.Completed,
                        task.Priority,
                        task.Multiplier,
                        task.Task!.Title,
                        task.Task.TimeFrame,
                        task.Task.CategoryTag,
                        task.Task.CoinReward
                    })
                    .ToListAsync(),
                quizAnswers = await _context.QuizQuestions
                    .AsNoTracking()
                    .Where(answer => answer.UserId == userId)
                    .Select(answer => new {
                        answer.QuizQuestionId,
                        quizTitle = answer.Quiz!.QuizTitle,
                        question = answer.Question!.QuestionTitle,
                        category = answer.Question.CategoryTag,
                        answer.AnswerValue
                    })
                    .ToListAsync(),
                categoryValues = await _context.UserCategoryValues
                    .AsNoTracking()
                    .Where(values => values.UserId == userId)
                    .Select(values => new {
                        values.Sleep,
                        values.Hydration,
                        values.Fitness,
                        values.Learning,
                        values.Organization,
                        values.Mood,
                        values.Nutrition,
                        values.Social,
                        values.Productivity,
                        values.Finance,
                        values.Exploration,
                        values.Habit,
                        values.Hobby,
                        values.Wellness,
                        values.Creativity
                    })
                    .SingleOrDefaultAsync()
            };

            Response.Headers.CacheControl = "no-store";
            var json = JsonSerializer.SerializeToUtf8Bytes(export, new JsonSerializerOptions(JsonSerializerDefaults.Web) {
                WriteIndented = true
            });
            return File(json, "application/json", $"InnerTide-user-data-{DateTime.UtcNow:yyyyMMdd}.json");
        }

        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> DeleteUserData([FromForm] string currentPassword) {
            if (User.Identity?.IsAuthenticated != true) {
                return Unauthorized();
            }

            var user = await userManager.GetUserAsync(User);
            if (user == null) {
                return Unauthorized();
            }

            if (string.IsNullOrWhiteSpace(currentPassword) ||
                !await userManager.CheckPasswordAsync(user, currentPassword)) {
                const string message = "Your current password is required to delete your account data.";
                return IsAjaxRequest()
                    ? BadRequest(new { success = false, message })
                    : AccountSettingsFailure(message);
            }

            await using var transaction = await _context.Database.BeginTransactionAsync();
            var userId = user.Id;
            await ClearUserAppDataAsync(userId);

            var deleteResult = await userManager.DeleteAsync(user);
            if (!deleteResult.Succeeded) {
                var message = string.Join(" ", deleteResult.Errors.Select(error => error.Description));
                return IsAjaxRequest()
                    ? Conflict(new { success = false, message })
                    : Conflict(message);
            }

            await transaction.CommitAsync();
            await signInManager.SignOutAsync();
            if (IsAjaxRequest()) {
                var redirectUrl = Url.Action(nameof(Index), new { resetAudioVolumes = "true" })
                    ?? throw new InvalidOperationException("The account deletion redirect URL could not be generated.");
                return Json(new { success = true, redirectUrl });
            }

            return RedirectToAction(nameof(Index), new { resetAudioVolumes = "true" });
        }

        [HttpPost]
        [ValidateAntiForgeryToken]
        public async Task<IActionResult> ClearUserData([FromForm] string currentPassword) {
            if (User.Identity?.IsAuthenticated != true) {
                return Unauthorized();
            }

            var user = await userManager.GetUserAsync(User);
            if (user == null) {
                return Unauthorized();
            }

            if (string.IsNullOrWhiteSpace(currentPassword) ||
                !await userManager.CheckPasswordAsync(user, currentPassword)) {
                return AccountSettingsFailure("Your current password is required to clear your saved app data.");
            }

            await using var transaction = await _context.Database.BeginTransactionAsync();
            await ClearUserAppDataAsync(user.Id);

            user.AccountLevel = 1;
            user.XPForNextLevel = 100;
            user.CurrentXP = 0;
            user.CoinCount = 0;
            user.SmallPelletCount = 0;
            user.LargePelletCount = 0;
            user.DailyTaskRegenerationCount = 0;
            user.WeeklyTaskRegenerationCount = 0;
            user.MonthlyTaskRegenerationCount = 0;
            user.ProfileAvatarType = string.Empty;
            user.ProfileAvatarItemId = string.Empty;
            user.ProfileAvatarSprite = string.Empty;
            user.ProfileAvatarName = string.Empty;
            user.ProfileAvatarColour = "#000000";
            user.DailyLastFreeTaskRefreshAt = null;
            user.WeeklyLastFreeTaskRefreshAt = null;
            user.MonthlyLastFreeTaskRefreshAt = null;
            user.FirstTimeLogin = false;

            var updateResult = await userManager.UpdateAsync(user);
            if (!updateResult.Succeeded) {
                return AccountSettingsFailure(string.Join(" ", updateResult.Errors.Select(error => error.Description)));
            }

            await transaction.CommitAsync();
            TempData["ClearedUserData"] = true;
            return RedirectToAction(nameof(Welcome));
        }

        private async System.Threading.Tasks.Task ClearUserAppDataAsync(string userId) {
            var aquariums = await _context.Aquariums.Where(aquarium => aquarium.UserId == userId).ToListAsync();
            var fish = await _context.UserFish.Where(item => item.UserId == userId).ToListAsync();
            var items = await _context.UserItems.Where(item => item.UserId == userId).ToListAsync();

            foreach (var aquarium in aquariums) {
                aquarium.FirstPlacedUserFishId = null;
            }
            foreach (var fishItem in fish) {
                fishItem.AquariumId = null;
            }
            foreach (var userItem in items) {
                userItem.AquariumId = null;
            }
            await _context.SaveChangesAsync();

            _context.UserTasks.RemoveRange(await _context.UserTasks.Where(task => task.UserId == userId).ToListAsync());
            _context.QuizQuestions.RemoveRange(await _context.QuizQuestions.Where(answer => answer.UserId == userId).ToListAsync());
            _context.Journals.RemoveRange(await _context.Journals.Where(journal => journal.UserId == userId).ToListAsync());
            _context.UserCategoryValues.RemoveRange(
                await _context.UserCategoryValues.Where(values => values.UserId == userId).ToListAsync());
            _context.UserItems.RemoveRange(items);
            _context.Aquariums.RemoveRange(aquariums);
            _context.UserFish.RemoveRange(fish);
            await _context.SaveChangesAsync();
        }

        private IActionResult AccountSettingsFailure(string message) {
            TempData["AccountSettingsMessage"] = message;
            TempData["AccountSettingsMessageType"] = "error";
            return RedirectToAction("Index", "Home");
        }

        [HttpPost]
        public async Task<IActionResult> AddCoins([FromBody] AddCoinModel model) {
            var user = await userManager.GetUserAsync(User);

            if (user == null)
                return Unauthorized();

            user.CoinCount += model.Amount;

            await userManager.UpdateAsync(user);

            return Ok(new { coins = user.CoinCount });
        }

        public async Task<IActionResult> GetCoins() {
            var user = await userManager.GetUserAsync(User);

            if (user == null)
                return Unauthorized();

            int coinCoint = user.CoinCount;

            string coinCountStr = coinCoint.ToString();

            return Json(new {
                coins = user.CoinCount
            });
        }
    }
}
