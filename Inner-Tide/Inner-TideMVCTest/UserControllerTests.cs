using Inner_Tide.Controllers;
using Inner_Tide.Data;
using Inner_Tide.Models;
using Inner_Tide.Services;
using Inner_Tide.ViewModels;

using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Abstractions;
using Microsoft.AspNetCore.Mvc.Filters;
using Microsoft.AspNetCore.Mvc.ViewFeatures;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Caching.Distributed;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using Moq;
using System.Net;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace Inner_TideMVCTest {
    [TestClass]
    public class UsersControllerTests {
        private ApplicationDbContext _context;
        private UsersController controller;

        private Mock<UserManager<User>> _userManagerMock;
        private Mock<SignInManager<User>> _signInManagerMock;
        private Mock<IEmailService> _emailServiceMock;
        private IDistributedCache _distributedCache;

        private Mock<UserManager<User>> GetMockUserManager() {
            var store = new Mock<IUserStore<User>>();

            return new Mock<UserManager<User>>(
                store.Object,
                Options.Create(new IdentityOptions()),
                new PasswordHasher<User>(),
                new List<IUserValidator<User>>(),
                new List<IPasswordValidator<User>>(),
                new UpperInvariantLookupNormalizer(),
                new IdentityErrorDescriber(),
                null,
                NullLogger<UserManager<User>>.Instance);
        }

        private Mock<SignInManager<User>> GetMockSignInManager(UserManager<User> userManager) {
            return new Mock<SignInManager<User>>(userManager, Mock.Of<IHttpContextAccessor>(), Mock.Of<IUserClaimsPrincipalFactory<User>>(), null, null, null, null);
        }

        [TestInitialize]
        public void TestInitialize() {
            var options = new DbContextOptionsBuilder<ApplicationDbContext>()
                .UseInMemoryDatabase(Guid.NewGuid().ToString())
                .ConfigureWarnings(warnings => warnings.Ignore(InMemoryEventId.TransactionIgnoredWarning))
                .Options;

            _context = new ApplicationDbContext(options);

            _userManagerMock = GetMockUserManager();
            _signInManagerMock = GetMockSignInManager(_userManagerMock.Object);
            _emailServiceMock = new Mock<IEmailService>();
            _emailServiceMock
                .Setup(service => service.SendVerificationEmailAsync(
                    It.IsAny<string>(),
                    It.IsAny<string>(),
                    It.IsAny<CancellationToken>()))
                .Returns(System.Threading.Tasks.Task.CompletedTask);
            _distributedCache = new ServiceCollection()
                .AddDistributedMemoryCache()
                .BuildServiceProvider()
                .GetRequiredService<IDistributedCache>();

            var testUser = new User { Id = "1", UserName = "TestUser", Email = "test@test.com", CoinCount = 0};

            _userManagerMock.Setup(x => x.GetUserAsync(It.IsAny<ClaimsPrincipal>())).ReturnsAsync(testUser);

            controller = new UsersController(
                _signInManagerMock.Object,
                _userManagerMock.Object,
                _context,
                new HttpClient(new StubProfileAvatarHttpMessageHandler()),
                NullLogger<UsersController>.Instance,
                new LevelRewardUnlockSettings(),
                _emailServiceMock.Object,
                _distributedCache,
                new EphemeralDataProtectionProvider());

            controller.ControllerContext = new ControllerContext {
                HttpContext = new DefaultHttpContext {
                    User = new ClaimsPrincipal( new ClaimsIdentity( new[] {
                                new Claim(ClaimTypes.NameIdentifier, testUser.Id)
                            }, "TestAuthentication"))
                }
            };
            controller.TempData = new TempDataDictionary(controller.ControllerContext.HttpContext, Mock.Of<ITempDataProvider>());
        }

        #region Index

        [TestMethod]
        public void UserLoadsIndexView() {
            //Act
            var result = (ViewResult)controller.Index();

            //Assert
            Assert.AreEqual(typeof(AccountViewModel), result.Model.GetType());
        }

        #endregion

        #region Data settings

        [TestMethod]
        public async System.Threading.Tasks.Task ExportUserDataIncludesOnlyTheSignedInUsersRecords() {
            _context.Journals.AddRange(
                new Journal {
                    UserId = "1",
                    JournalTitle = "My journal",
                    JournalContent = "Private entry",
                    JournalCreation = DateTime.UtcNow
                },
                new Journal {
                    UserId = "another-user",
                    JournalTitle = "Other journal",
                    JournalContent = "Do not export",
                    JournalCreation = DateTime.UtcNow
                });
            await _context.SaveChangesAsync();

            var result = (FileContentResult)await controller.ExportUserData();
            using var json = JsonDocument.Parse(result.FileContents);
            var journals = json.RootElement.GetProperty("journals");

            Assert.AreEqual("application/json", result.ContentType);
            Assert.AreEqual(1, journals.GetArrayLength());
            Assert.AreEqual("My journal", journals[0].GetProperty("journalTitle").GetString());
            Assert.IsFalse(Encoding.UTF8.GetString(result.FileContents).Contains("Do not export"));
        }

        [TestMethod]
        public async System.Threading.Tasks.Task DeleteUserDataRequiresTheCurrentPassword() {
            _userManagerMock
                .Setup(manager => manager.CheckPasswordAsync(It.IsAny<User>(), It.IsAny<string>()))
                .ReturnsAsync(false);

            var result = await controller.DeleteUserData("wrong-password");

            Assert.IsInstanceOfType(result, typeof(RedirectToActionResult));
            _userManagerMock.Verify(manager => manager.DeleteAsync(It.IsAny<User>()), Times.Never);
        }

        [TestMethod]
        public async System.Threading.Tasks.Task DeleteUserDataRemovesOnlyTheSignedInUsersRecords() {
            _context.Journals.AddRange(
                new Journal {
                    UserId = "1",
                    JournalTitle = "My journal",
                    JournalContent = "Delete this",
                    JournalCreation = DateTime.UtcNow
                },
                new Journal {
                    UserId = "another-user",
                    JournalTitle = "Other journal",
                    JournalContent = "Keep this",
                    JournalCreation = DateTime.UtcNow
                });
            _context.Aquariums.AddRange(
                new Aquarium { UserId = "1", MaxFish = 10, MaxObjects = 5, CurrentFish = 0, CurrentObjects = 0, CompletionPercentage = 0 },
                new Aquarium { UserId = "another-user", MaxFish = 10, MaxObjects = 5, CurrentFish = 0, CurrentObjects = 0, CompletionPercentage = 0 });
            await _context.SaveChangesAsync();

            _userManagerMock
                .Setup(manager => manager.CheckPasswordAsync(It.IsAny<User>(), It.IsAny<string>()))
                .ReturnsAsync(true);
            _userManagerMock
                .Setup(manager => manager.DeleteAsync(It.IsAny<User>()))
                .ReturnsAsync(IdentityResult.Success);

            var result = await controller.DeleteUserData("correct-password");

            Assert.IsInstanceOfType(result, typeof(RedirectToActionResult));
            Assert.AreEqual(0, await _context.Journals.CountAsync(journal => journal.UserId == "1"));
            Assert.AreEqual(1, await _context.Journals.CountAsync(journal => journal.UserId == "another-user"));
            Assert.AreEqual(0, await _context.Aquariums.CountAsync(aquarium => aquarium.UserId == "1"));
            Assert.AreEqual(1, await _context.Aquariums.CountAsync(aquarium => aquarium.UserId == "another-user"));
            _userManagerMock.Verify(manager => manager.DeleteAsync(It.IsAny<User>()), Times.Once);
        }

        [TestMethod]
        public async System.Threading.Tasks.Task ProfileAvatarOptionsIncludeLevelLockedFishAndObjects() {
            var user = await _userManagerMock.Object.GetUserAsync(controller.User);
            Assert.IsNotNull(user);
            user.AccountLevel = 1;

            var result = (JsonResult)await controller.GetProfileAvatarOptions();
            var options = ((IEnumerable<ProfileAvatarOptionViewModel>)result.Value!).ToList();

            var lockedFish = options.Single(option => option.ItemId == "locked-fish");
            Assert.IsTrue(lockedFish.IsLocked);
            Assert.AreEqual(2, lockedFish.RequiredLevel);

            var lockedObject = options.Single(option => option.ItemId == "locked-object");
            Assert.IsTrue(lockedObject.IsLocked);
            Assert.AreEqual(LevelRewardCatalog.ObjectStoreUnlockLevel, lockedObject.RequiredLevel);
        }

        [TestMethod]
        public async System.Threading.Tasks.Task ProfileAvatarCannotUseFishOwnedByAnotherUser() {
            _context.UserFish.Add(new UserFish {
                UserId = "another-user",
                FishId = "fish-not-owned",
                IsInAquarium = false,
                xCord = 0,
                yCord = 0,
                HasViewedInfo = false
            });
            await _context.SaveChangesAsync();

            var result = await controller.UpdateProfileAvatar(new ProfileAvatarViewModel {
                ItemType = "fish",
                ItemId = "fish-not-owned",
                BackgroundColor = "#33aacc"
            });

            Assert.IsInstanceOfType(result, typeof(NotFoundObjectResult));
        }

        [TestMethod]
        public async System.Threading.Tasks.Task ProfileAvatarSavesOwnedFishAndDarkensItsBackgroundColor() {
            _context.UserFish.Add(new UserFish {
                UserId = "1",
                FishId = "owned-fish",
                IsInAquarium = false,
                xCord = 0,
                yCord = 0,
                HasViewedInfo = false
            });
            await _context.SaveChangesAsync();

            User? updatedUser = null;
            _userManagerMock
                .Setup(manager => manager.UpdateAsync(It.IsAny<User>()))
                .Callback<User>(user => updatedUser = user)
                .ReturnsAsync(IdentityResult.Success);

            var result = (JsonResult)await controller.UpdateProfileAvatar(new ProfileAvatarViewModel {
                ItemType = "fish",
                ItemId = "owned-fish",
                BackgroundColor = "#336699"
            });

            using var json = JsonDocument.Parse(JsonSerializer.Serialize(result.Value));
            Assert.AreEqual("fish", json.RootElement.GetProperty("type").GetString());
            Assert.AreEqual("/assets/avatar-fish.webp", json.RootElement.GetProperty("sprite").GetString());
            Assert.AreEqual("#336699", json.RootElement.GetProperty("color").GetString());
            Assert.AreEqual("#1C3854", json.RootElement.GetProperty("darkenedColor").GetString());
            Assert.AreEqual("owned-fish", updatedUser?.ProfileAvatarItemId);
            Assert.AreEqual("Clownfish", updatedUser?.ProfileAvatarName);
        }

        [TestMethod]
        public async System.Threading.Tasks.Task ProfileAvatarCanBeClearedWithoutSavingNullProfileFields() {
            User? updatedUser = null;
            _userManagerMock
                .Setup(manager => manager.UpdateAsync(It.IsAny<User>()))
                .Callback<User>(user => updatedUser = user)
                .ReturnsAsync(IdentityResult.Success);
            var urlHelper = new Mock<IUrlHelper>();
            urlHelper.Setup(helper => helper.Content("~/img/placeholder.webp"))
                .Returns("/img/placeholder.webp");
            controller.Url = urlHelper.Object;

            var result = await controller.UpdateProfileAvatar(new ProfileAvatarViewModel());

            Assert.IsInstanceOfType(result, typeof(JsonResult));
            Assert.IsNotNull(updatedUser);
            Assert.AreEqual(string.Empty, updatedUser.ProfileAvatarType);
            Assert.AreEqual(string.Empty, updatedUser.ProfileAvatarItemId);
            Assert.AreEqual(string.Empty, updatedUser.ProfileAvatarSprite);
            Assert.AreEqual(string.Empty, updatedUser.ProfileAvatarName);
            Assert.AreEqual("#000000", updatedUser.ProfileAvatarColour);
        }

        #endregion

        #region Skip setup quiz

        [TestMethod]
        public async System.Threading.Tasks.Task SkipSetupQuizRedirectsToSetupQuizWithoutCompletingOnboarding() {
            var result = (RedirectToActionResult)await controller.SkipSetupQuiz();

            Assert.AreEqual("SetupQuiz", result.ActionName);
            Assert.AreEqual(0, await _context.QuizQuestions.CountAsync());
            _userManagerMock.Verify(manager => manager.UpdateAsync(It.IsAny<User>()), Times.Never);
        }

        [TestMethod]
        public async System.Threading.Tasks.Task ChoosingNotToStartSetupQuizStillRequiresQuiz() {
            var result = (RedirectToActionResult)await controller.ChooseSetup(false);

            Assert.AreEqual("SetupQuiz", result.ActionName);
            _userManagerMock.Verify(manager => manager.UpdateAsync(It.IsAny<User>()), Times.Never);
        }

        [TestMethod]
        public async System.Threading.Tasks.Task SetupQuizGateRedirectsIncompleteUsersFromOtherPagesToWelcome() {
            var actionContext = CreateSetupGateContext("Home", "Index", "GET", out var filters);
            var executingContext = new ActionExecutingContext(
                actionContext,
                filters,
                new Dictionary<string, object?>(),
                controller);
            var nextWasCalled = false;
            ActionExecutionDelegate next = () => {
                nextWasCalled = true;
                return System.Threading.Tasks.Task.FromResult(
                    new ActionExecutedContext(actionContext, filters, controller));
            };

            await new SetupQuizGateFilter(_userManagerMock.Object)
                .OnActionExecutionAsync(executingContext, next);

            Assert.IsFalse(nextWasCalled);
            var redirect = (RedirectToActionResult)executingContext.Result;
            Assert.AreEqual("Welcome", redirect.ActionName);
            Assert.AreEqual("Users", redirect.ControllerName);
            Assert.AreEqual(true, redirect.RouteValues["setupRequired"]);
        }

        [TestMethod]
        public async System.Threading.Tasks.Task SetupQuizGateAllowsCompletedUsersToAccessOtherPages() {
            _userManagerMock
                .Setup(manager => manager.GetUserAsync(It.IsAny<ClaimsPrincipal>()))
                .ReturnsAsync(new User { Id = "1", FirstTimeLogin = true });
            var actionContext = CreateSetupGateContext("Home", "Index", "GET", out var filters);
            var executingContext = new ActionExecutingContext(
                actionContext,
                filters,
                new Dictionary<string, object?>(),
                controller);
            var nextWasCalled = false;
            ActionExecutionDelegate next = () => {
                nextWasCalled = true;
                return System.Threading.Tasks.Task.FromResult(
                    new ActionExecutedContext(actionContext, filters, controller));
            };

            await new SetupQuizGateFilter(_userManagerMock.Object)
                .OnActionExecutionAsync(executingContext, next);

            Assert.IsTrue(nextWasCalled);
            Assert.IsNull(executingContext.Result);
        }

        [TestMethod]
        public async System.Threading.Tasks.Task SetupQuizGateAllowsSetupRoutesAndRejectsOtherPosts() {
            var setupActionContext = CreateSetupGateContext("Users", "SetupQuiz", "GET", out var setupFilters);
            var setupContext = new ActionExecutingContext(
                setupActionContext,
                setupFilters,
                new Dictionary<string, object?>(),
                controller);
            var setupRouteWasCalled = false;
            ActionExecutionDelegate setupNext = () => {
                setupRouteWasCalled = true;
                return System.Threading.Tasks.Task.FromResult(
                    new ActionExecutedContext(setupActionContext, setupFilters, controller));
            };
            await new SetupQuizGateFilter(_userManagerMock.Object)
                .OnActionExecutionAsync(setupContext, setupNext);
            Assert.IsTrue(setupRouteWasCalled);

            var postActionContext = CreateSetupGateContext("Home", "Index", "POST", out var postFilters);
            var postContext = new ActionExecutingContext(
                postActionContext,
                postFilters,
                new Dictionary<string, object?>(),
                controller);
            var postRouteWasCalled = false;
            ActionExecutionDelegate postNext = () => {
                postRouteWasCalled = true;
                return System.Threading.Tasks.Task.FromResult(
                    new ActionExecutedContext(postActionContext, postFilters, controller));
            };
            await new SetupQuizGateFilter(_userManagerMock.Object)
                .OnActionExecutionAsync(postContext, postNext);

            Assert.IsFalse(postRouteWasCalled);
            Assert.AreEqual(StatusCodes.Status403Forbidden, ((ContentResult)postContext.Result).StatusCode);
        }

        [TestMethod]
        public async System.Threading.Tasks.Task MyInnerTideReturnsToItsOriginatingMenu() {
            _context.UserCategoryValues.Add(new UserCategoryValues { UserId = "1" });
            await _context.SaveChangesAsync();

            var quizResult = (ViewResult)await controller.MyInnerTide("quiz");
            Assert.AreEqual(true, quizResult.ViewData["InnerTideReturnToQuiz"]);

            var taskResult = (ViewResult)await controller.MyInnerTide("task");
            Assert.AreEqual(false, taskResult.ViewData["InnerTideReturnToQuiz"]);
        }

        #endregion

        private ActionContext CreateSetupGateContext(
            string controllerName,
            string actionName,
            string method,
            out List<IFilterMetadata> filters) {
            var httpContext = new DefaultHttpContext {
                User = new ClaimsPrincipal(new ClaimsIdentity(new[] {
                    new Claim(ClaimTypes.NameIdentifier, "1")
                }, "TestAuthentication"))
            };
            httpContext.Request.Method = method;
            var routeData = new Microsoft.AspNetCore.Routing.RouteData();
            routeData.Values["controller"] = controllerName;
            routeData.Values["action"] = actionName;
            filters = new List<IFilterMetadata>();
            return new ActionContext(httpContext, routeData, new ActionDescriptor());
        }

        #region "Register"

        [TestMethod]
        public async System.Threading.Tasks.Task RegisterReturnsIndexWhenModelStateInvalid() {
            // Arrange
            controller.ModelState.AddModelError("Test", "Error");

            var model = new AccountViewModel {
                Register = new RegisterViewModel()
            };

            // Act
            var result = (ViewResult)await controller.Register(model);

            // Assert
            Assert.AreEqual("Index", result.ViewName);
        }

        [TestMethod]
        public async System.Threading.Tasks.Task RegisterSendsCodeAndShowsVerificationDialog() {
            string sentCode = string.Empty;
            _emailServiceMock
                .Setup(service => service.SendVerificationEmailAsync(
                    It.IsAny<string>(),
                    It.IsAny<string>(),
                    It.IsAny<CancellationToken>()))
                .Callback<string, string, CancellationToken>((_, code, _) => sentCode = code)
                .Returns(System.Threading.Tasks.Task.CompletedTask);

            var model = new AccountViewModel {
                Register = new RegisterViewModel {
                    UserName = "TestUser",
                    Email = "test@test.com",
                    Password = "Test1234!"
                }
            };

            var result = (ViewResult)await controller.Register(model);

            Assert.AreEqual("Index", result.ViewName);
            Assert.AreEqual(true, result.ViewData["ShowRegistrationCode"]);
            Assert.AreEqual(4, sentCode.Length);
            _userManagerMock.Verify(manager => manager.CreateAsync(It.IsAny<User>()), Times.Never);
            _emailServiceMock.Verify(service => service.SendVerificationEmailAsync(
                "test@test.com",
                It.IsAny<string>(),
                It.IsAny<CancellationToken>()), Times.Once);
        }

        [TestMethod]
        public async System.Threading.Tasks.Task RegisterAjaxReturnsVerificationChallengeWithoutRenderingPage() {
            _emailServiceMock
                .Setup(service => service.SendVerificationEmailAsync(
                    It.IsAny<string>(),
                    It.IsAny<string>(),
                    It.IsAny<CancellationToken>()))
                .Returns(System.Threading.Tasks.Task.CompletedTask);
            controller.HttpContext.Request.Headers["X-Requested-With"] = "XMLHttpRequest";

            var result = await controller.Register(new AccountViewModel {
                Register = new RegisterViewModel {
                    UserName = "TestUser",
                    Email = "test@test.com",
                    Password = "Test1234!"
                }
            });

            Assert.IsInstanceOfType(result, typeof(JsonResult));
            using var json = JsonDocument.Parse(JsonSerializer.Serialize(((JsonResult)result).Value));
            Assert.AreEqual(true, json.RootElement.GetProperty("success").GetBoolean());
            Assert.AreEqual("test@test.com", json.RootElement.GetProperty("email").GetString());
            Assert.AreEqual(64, json.RootElement.GetProperty("challengeId").GetString()?.Length);
        }

        [TestMethod]
        public async System.Threading.Tasks.Task ResendRegistrationCodeResendsExistingCodeAndEnforcesCooldown() {
            var sentCodes = new List<string>();
            _emailServiceMock
                .Setup(service => service.SendVerificationEmailAsync(
                    It.IsAny<string>(),
                    It.IsAny<string>(),
                    It.IsAny<CancellationToken>()))
                .Callback<string, string, CancellationToken>((_, code, _) => sentCodes.Add(code))
                .Returns(System.Threading.Tasks.Task.CompletedTask);
            var registrationResult = (ViewResult)await controller.Register(new AccountViewModel {
                Register = new RegisterViewModel {
                    UserName = "TestUser",
                    Email = "test@test.com",
                    Password = "Test1234!"
                }
            });
            var challengeId = (string)registrationResult.ViewData["RegistrationCodeChallengeId"];
            var normalizedEmailHash = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes("TEST@TEST.COM")));
            await _distributedCache.RemoveAsync($"registration-cooldown:registration-email:{normalizedEmailHash}");

            var resendResult = (JsonResult)await controller.ResendRegistrationCode(challengeId);

            using var json = JsonDocument.Parse(JsonSerializer.Serialize(resendResult.Value));
            Assert.AreEqual(true, json.RootElement.GetProperty("success").GetBoolean());
            Assert.AreEqual(2, sentCodes.Count);
            Assert.AreEqual(sentCodes[0], sentCodes[1]);

            var cooldownResult = (ObjectResult)await controller.ResendRegistrationCode(challengeId);
            Assert.AreEqual(StatusCodes.Status429TooManyRequests, cooldownResult.StatusCode);
            _emailServiceMock.Verify(service => service.SendVerificationEmailAsync(
                "test@test.com",
                It.IsAny<string>(),
                It.IsAny<CancellationToken>()), Times.Exactly(2));
        }

        [TestMethod]
        public async System.Threading.Tasks.Task VerifyRegistrationCodeKeepsDialogOpenWhenCodeIsIncorrect() {
            string sentCode = string.Empty;
            _emailServiceMock
                .Setup(service => service.SendVerificationEmailAsync(
                    It.IsAny<string>(),
                    It.IsAny<string>(),
                    It.IsAny<CancellationToken>()))
                .Callback<string, string, CancellationToken>((_, code, _) => sentCode = code)
                .Returns(System.Threading.Tasks.Task.CompletedTask);

            var registrationResult = (ViewResult)await controller.Register(new AccountViewModel {
                Register = new RegisterViewModel {
                    UserName = "TestUser",
                    Email = "test@test.com",
                    Password = "Test1234!"
                }
            });
            var challengeId = (string)registrationResult.ViewData["RegistrationCodeChallengeId"];
            var incorrectCode = sentCode == "0000" ? "0001" : "0000";

            var result = (ViewResult)await controller.VerifyRegistrationCode(challengeId, incorrectCode);

            Assert.AreEqual("Index", result.ViewName);
            Assert.AreEqual(true, result.ViewData["ShowRegistrationCode"]);
            Assert.IsTrue(((string)result.ViewData["RegistrationCodeError"]).Contains("attempts remaining"));
            _userManagerMock.Verify(manager => manager.CreateAsync(It.IsAny<User>()), Times.Never);
        }

        [TestMethod]
        public async System.Threading.Tasks.Task VerifyRegistrationCodeCreatesUserAndSignsIn() {
            string sentCode = string.Empty;
            _emailServiceMock
                .Setup(service => service.SendVerificationEmailAsync(
                    It.IsAny<string>(),
                    It.IsAny<string>(),
                    It.IsAny<CancellationToken>()))
                .Callback<string, string, CancellationToken>((_, code, _) => sentCode = code)
                .Returns(System.Threading.Tasks.Task.CompletedTask);
            _userManagerMock.Setup(manager => manager.CreateAsync(It.IsAny<User>()))
                .ReturnsAsync(IdentityResult.Success);

            var registrationResult = (ViewResult)await controller.Register(new AccountViewModel {
                Register = new RegisterViewModel {
                    UserName = "TestUser",
                    Email = "test@test.com",
                    Password = "Test1234!"
                }
            });
            var challengeId = (string)registrationResult.ViewData["RegistrationCodeChallengeId"];

            var result = (RedirectToActionResult)await controller.VerifyRegistrationCode(challengeId, sentCode);

            Assert.AreEqual("Welcome", result.ActionName);
            Assert.AreEqual(1, await _context.Aquariums.CountAsync());
            _userManagerMock.Verify(
                manager => manager.CreateAsync(It.Is<User>(
                    user => user.EmailConfirmed
                        && user.ProfileAvatarColour == "#000000"
                        && user.ProfileAvatarType == string.Empty
                        && user.ProfileAvatarItemId == string.Empty
                        && user.ProfileAvatarSprite == string.Empty
                        && user.ProfileAvatarName == string.Empty)),
                Times.Once);
        }
        #endregion

        #region "Login"
        [TestMethod]
        public async System.Threading.Tasks.Task LoginReturnsIndexWhenModelStateInvalid() {
            // Arrange
            controller.ModelState.AddModelError("Test", "Error");

            var model = new AccountViewModel {
                Login = new LoginViewModel()
            };

            // Act
            var result = (ViewResult)await controller.Login(model);

            // Assert
            Assert.AreEqual("Index", result.ViewName);
        }

        [TestMethod]
        public async System.Threading.Tasks.Task LoginReturnsIndexWhenUserNotFound() {
            // Arrange
            _userManagerMock.Setup(x => x.FindByEmailAsync(It.IsAny<string>())).ReturnsAsync((User)null);

            var model = new AccountViewModel {
                Login = new LoginViewModel {
                    EmailOrUserName = "missing@test.com",
                    Password = "Password123!"
                }
            };

            // Act
            var result = (ViewResult)await controller.Login(model);

            // Assert
            Assert.AreEqual("Index", result.ViewName);
        }


        [TestMethod]
        public async System.Threading.Tasks.Task LoginReturnsIndexWhenSignInFails() {
            // Arrange
            var user = new User {
                Id = "1",
                UserName = "Test",
                Email = "test@test.com"
            };

            _userManagerMock.Setup(x => x.FindByEmailAsync(It.IsAny<string>())).ReturnsAsync(user);

            _signInManagerMock.Setup(x => x.PasswordSignInAsync(
                    It.IsAny<string>(),
                    It.IsAny<string>(),
                    It.IsAny<bool>(),
                    false)).ReturnsAsync(Microsoft.AspNetCore.Identity.SignInResult.Failed);

            var model = new AccountViewModel {
                Login = new LoginViewModel {
                    EmailOrUserName = user.Email,
                    Password = "WrongPassword"
                }
            };

            // Act
            var result = (ViewResult)await controller.Login(model);

            // Assert
            Assert.AreEqual("Index", result.ViewName);
        }

        [TestMethod]
        public async System.Threading.Tasks.Task LoginReturnsIndexViewWhenUserNotFound() {
            // Arrange
            _userManagerMock.Setup(x => x.FindByEmailAsync(It.IsAny<string>())).ReturnsAsync((User)null);

            _userManagerMock.Setup(x => x.FindByNameAsync(It.IsAny<string>())).ReturnsAsync((User)null);

            var model = new AccountViewModel {
                Login = new LoginViewModel {
                    EmailOrUserName = "test@test.com",
                    Password = "Password123!"
                }
            };

            // Act
            var result = await controller.Login(model);

            // Assert
            var viewResult = result as ViewResult;


            Assert.AreEqual("Index", viewResult.ViewName);
        }

        [TestMethod]
        public async System.Threading.Tasks.Task LoginRedirectsHomeWhenSuccessful() {
            // Arrange
            var user = new User {
                Id = "1",
                UserName = "Test",
                Email = "test@test.com",
                FirstTimeLogin = true
            };

            _userManagerMock.Setup(x => x.FindByEmailAsync(It.IsAny<string>())).ReturnsAsync(user);

            _userManagerMock.Setup(x => x.GetUserAsync(It.IsAny<ClaimsPrincipal>())).ReturnsAsync(user);

            _signInManagerMock.Setup(x => x.PasswordSignInAsync(
                    It.IsAny<string>(),
                    It.IsAny<string>(),
                    It.IsAny<bool>(),
                    false)).ReturnsAsync(Microsoft.AspNetCore.Identity.SignInResult.Success);

            var model = new AccountViewModel {
                Login = new LoginViewModel {
                    EmailOrUserName = user.Email,
                    Password = "Password123!"
                }
            };

            // Act
            var result = (RedirectToActionResult)await controller.Login(model);

            // Assert
            Assert.AreEqual("Index", result.ActionName);
        }

        [TestMethod]
        public async System.Threading.Tasks.Task LoginCreatesAquariumWhenUserHasNone() {
            // Arrange
            var user = new User {
                Id = "1",
                UserName = "Test",
                Email = "test@test.com"
            };

            _userManagerMock.Setup(x => x.FindByEmailAsync(It.IsAny<string>())).ReturnsAsync(user);
            _userManagerMock.Setup(x => x.GetUserAsync(It.IsAny<ClaimsPrincipal>())).ReturnsAsync(user);

            _signInManagerMock.Setup(x => x.PasswordSignInAsync(
                    It.IsAny<string>(),
                    It.IsAny<string>(),
                    It.IsAny<bool>(),
                    false)).ReturnsAsync(Microsoft.AspNetCore.Identity.SignInResult.Success);

            var model = new AccountViewModel {
                Login = new LoginViewModel {
                    EmailOrUserName = user.Email,
                    Password = "Password123!"
                }
            };

            // Act
            await controller.Login(model);

            // Assert
            Assert.AreEqual(1, _context.Aquariums.Count(a => a.UserId == user.Id));
        }

        #endregion

        #region Logout

        [TestMethod]
        public async System.Threading.Tasks.Task LogoutRedirectsHome() {
            //Act
            var result = (RedirectToActionResult) await controller.Logout();

            //Assert
            Assert.AreEqual("Index", result.ActionName);
        }

        #endregion

        #region VerifyEmail

        [TestMethod]
        public void VerifyEmailLoadsVerifyEmailView() {
            //Act
            var result = (ViewResult)controller.VerifyEmail();

            //Assert
            Assert.AreEqual("VerifyEmail", result.ViewName);
        }

        [TestMethod]
        public async System.Threading.Tasks.Task VerifyEmailReturnsVerifyEmailWhenUserNotFound() {
            //Arrange
            _userManagerMock.Setup(x => x.FindByEmailAsync(It.IsAny<string>())).ReturnsAsync((User)null);

            var model = new VerifyEmailViewModel { Email = "missing@test.com" };
            var result = (ViewResult)await controller.VerifyEmail(model);

            //Assert
            Assert.AreEqual("VerifyEmail", result.ViewName);
            Assert.IsTrue(((VerifyEmailViewModel)result.Model).CodeSent);
        }

        [TestMethod]
        public async System.Threading.Tasks.Task PasswordResetRequiresEmailCodeBeforeChangingPassword() {
            var user = new User {
                Id = "password-reset-user",
                UserName = "TestUser",
                Email = "test@test.com"
            };
            var sentCode = "";
            _userManagerMock.Setup(x => x.FindByEmailAsync(user.Email)).ReturnsAsync(user);
            _userManagerMock.Setup(x => x.FindByIdAsync(user.Id)).ReturnsAsync(user);
            _userManagerMock.Setup(x => x.GeneratePasswordResetTokenAsync(user)).ReturnsAsync("identity-reset-token");
            _userManagerMock.Setup(x => x.ResetPasswordAsync(user, "identity-reset-token", "NewPass123!"))
                .ReturnsAsync(IdentityResult.Success);
            _emailServiceMock
                .Setup(service => service.SendVerificationEmailAsync(
                    user.Email,
                    It.IsAny<string>(),
                    It.IsAny<CancellationToken>()))
                .Callback<string, string, CancellationToken>((_, code, _) => sentCode = code)
                .Returns(System.Threading.Tasks.Task.CompletedTask);

            var requestResult = (ViewResult)await controller.VerifyEmail(new VerifyEmailViewModel {
                Email = user.Email
            });
            var challengeId = ((VerifyEmailViewModel)requestResult.Model).ChallengeId
                ?? throw new InvalidOperationException("Password reset challenge was not returned.");
            Assert.IsTrue(((VerifyEmailViewModel)requestResult.Model).CodeSent);
            Assert.AreEqual(4, sentCode.Length);
            _userManagerMock.Verify(x => x.GeneratePasswordResetTokenAsync(user), Times.Never);

            var incorrectCode = sentCode == "0000" ? "0001" : "0000";
            var incorrectResult = (ViewResult)await controller.VerifyEmailCode(challengeId, incorrectCode);
            Assert.IsTrue(((VerifyEmailViewModel)incorrectResult.Model).StatusMessage!.Contains("attempts remaining"));
            _userManagerMock.Verify(x => x.GeneratePasswordResetTokenAsync(user), Times.Never);

            var verifiedResult = (ViewResult)await controller.VerifyEmailCode(challengeId, sentCode);
            Assert.AreEqual("ChangePassword", verifiedResult.ViewName);
            var passwordModel = (ChangePasswordViewModel)verifiedResult.Model;
            Assert.AreNotEqual(challengeId, passwordModel.ResetChallengeId);

            var challengeCannotResetPassword = await controller.ChangePassword(new ChangePasswordViewModel {
                ResetChallengeId = challengeId,
                NewPassword = "NewPass123!",
                ConfirmNewPassword = "NewPass123!"
            });
            Assert.IsInstanceOfType(challengeCannotResetPassword, typeof(RedirectToActionResult));

            var resetResult = (RedirectToActionResult)await controller.ChangePassword(new ChangePasswordViewModel {
                ResetChallengeId = passwordModel.ResetChallengeId,
                NewPassword = "NewPass123!",
                ConfirmNewPassword = "NewPass123!"
            });

            Assert.AreEqual("Index", resetResult.ActionName);
            Assert.AreEqual(true, resetResult.RouteValues["skipStartupVideo"]);
            _userManagerMock.Verify(x => x.ResetPasswordAsync(user, "identity-reset-token", "NewPass123!"), Times.Once);
        }

        #endregion

        #region EmailChange

        [TestMethod]
        public async System.Threading.Tasks.Task EmailChangeUpdatesAddressOnlyAfterCorrectVerificationCode() {
            var user = new User {
                Id = "email-change-user",
                UserName = "TestUser",
                Email = "test@test.com",
                EmailConfirmed = false
            };
            var sentCode = "";
            _userManagerMock.Setup(x => x.GetUserAsync(It.IsAny<ClaimsPrincipal>())).ReturnsAsync(user);
            _userManagerMock.Setup(x => x.CheckPasswordAsync(user, "correct-password")).ReturnsAsync(true);
            _userManagerMock.Setup(x => x.FindByEmailAsync("new@test.com")).ReturnsAsync((User?)null);
            _userManagerMock.Setup(x => x.UpdateAsync(user)).ReturnsAsync(IdentityResult.Success);
            _signInManagerMock.Setup(x => x.RefreshSignInAsync(user)).Returns(System.Threading.Tasks.Task.CompletedTask);
            _emailServiceMock
                .Setup(service => service.SendVerificationEmailAsync(
                    "new@test.com",
                    It.IsAny<string>(),
                    It.IsAny<CancellationToken>()))
                .Callback<string, string, CancellationToken>((_, code, _) => sentCode = code)
                .Returns(System.Threading.Tasks.Task.CompletedTask);

            var requestResult = await controller.RequestEmailChangeCode(new AccountSettingsViewModel {
                CurrentPassword = "correct-password",
                NewEmail = "new@test.com"
            });

            Assert.IsInstanceOfType(requestResult, typeof(JsonResult));
            Assert.AreEqual("test@test.com", user.Email);
            Assert.IsFalse(user.EmailConfirmed);
            Assert.AreEqual(4, sentCode.Length);

            var requestData = JsonSerializer.SerializeToElement(((JsonResult)requestResult).Value);
            var challengeId = requestData.GetProperty("challengeId").GetString();
            var validChallengeId = challengeId
                ?? throw new InvalidOperationException("Email verification response did not include a challenge ID.");

            var incorrectCode = sentCode == "0000" ? "0001" : "0000";
            var incorrectCodeResult = await controller.VerifyEmailChangeCode(validChallengeId, incorrectCode);

            Assert.IsInstanceOfType(incorrectCodeResult, typeof(ObjectResult));
            Assert.AreEqual(StatusCodes.Status400BadRequest, ((ObjectResult)incorrectCodeResult).StatusCode);
            Assert.AreEqual("test@test.com", user.Email);
            Assert.IsFalse(user.EmailConfirmed);

            var verifyResult = await controller.VerifyEmailChangeCode(validChallengeId, sentCode);

            Assert.IsInstanceOfType(verifyResult, typeof(JsonResult));
            Assert.AreEqual("new@test.com", user.Email);
            Assert.IsTrue(user.EmailConfirmed);
            _signInManagerMock.Verify(x => x.RefreshSignInAsync(user), Times.Once);
        }

        #endregion

        #region AccountPasswordChange

        [TestMethod]
        public async System.Threading.Tasks.Task AccountPasswordChangeRequiresCurrentPasswordAndRefreshesSignIn() {
            var user = new User {
                Id = "password-change-user",
                UserName = "TestUser",
                Email = "test@test.com"
            };
            _userManagerMock.Setup(x => x.GetUserAsync(It.IsAny<ClaimsPrincipal>())).ReturnsAsync(user);
            _userManagerMock.Setup(x => x.ChangePasswordAsync(user, "current-password", "new-password"))
                .ReturnsAsync(IdentityResult.Success);
            _signInManagerMock.Setup(x => x.RefreshSignInAsync(user)).Returns(System.Threading.Tasks.Task.CompletedTask);

            var result = await controller.UpdateAccountPassword(new AccountPasswordChangeViewModel {
                CurrentPassword = "current-password",
                NewPassword = "new-password",
                ConfirmNewPassword = "new-password"
            });

            Assert.IsInstanceOfType(result, typeof(JsonResult));
            _userManagerMock.Verify(
                x => x.ChangePasswordAsync(user, "current-password", "new-password"),
                Times.Once);
            _signInManagerMock.Verify(x => x.RefreshSignInAsync(user), Times.Once);
        }

        #endregion

        #region ChangePassword

        [TestMethod]
        public void ChangePasswordRedirectsToEmailVerificationWithoutResetChallenge() {
            var result = (RedirectToActionResult)controller.ChangePassword();

            Assert.AreEqual("VerifyEmail", result.ActionName);
        }

        #endregion

        #region AddCoins

        [TestMethod]
        public async System.Threading.Tasks.Task AddCoinsReturnsUnauthorizedWhenUserMissing() {
            //Arrange
            _userManagerMock.Setup(x => x.GetUserAsync(It.IsAny<ClaimsPrincipal>())).ReturnsAsync((User)null);

            //Act
            var result = await controller.AddCoins(new AddCoinModel());

            //Assert
            Assert.IsInstanceOfType(result, typeof(UnauthorizedResult));
        }

        [TestMethod]
        public async System.Threading.Tasks.Task AddCoinsReturnsOkResult() {
            //Act
            var result = await controller.AddCoins( new AddCoinModel { Amount = 50 });

            //Assert
            Assert.IsInstanceOfType(result, typeof(OkObjectResult));
        }

        [TestMethod]
        public async System.Threading.Tasks.Task AddCoinsAddsCoinsToUser() {
            // Arrange
            var user = new User {
                Id = "1",
                CoinCount = 100
            };
            _userManagerMock.Setup(x => x.GetUserAsync(It.IsAny<ClaimsPrincipal>())).ReturnsAsync(user);

            // Act
            await controller.AddCoins(new AddCoinModel { Amount = 50 });

            // Assert
            Assert.AreEqual(150, user.CoinCount);
        }

        #endregion

        #region GetCoins

        [TestMethod]
        public async System.Threading.Tasks.Task GetCoinsReturnsUnauthorizedWhenUserMissing() {
            //Arrange
            _userManagerMock.Setup(x => x.GetUserAsync(It.IsAny<ClaimsPrincipal>())).ReturnsAsync((User)null);

            //Act
            var result = await controller.GetCoins();

            //Assert
            Assert.IsInstanceOfType(result, typeof(UnauthorizedResult));
        }

        [TestMethod]
        public async System.Threading.Tasks.Task GetCoinsReturnsJson() {
            //Act
            var result = await controller.GetCoins();

            //Assert
            Assert.IsInstanceOfType(result,typeof(JsonResult));
        }
        #endregion

        private sealed class StubProfileAvatarHttpMessageHandler : HttpMessageHandler {
            protected override System.Threading.Tasks.Task<HttpResponseMessage> SendAsync(
                HttpRequestMessage request,
                CancellationToken cancellationToken) {
                var path = request.RequestUri?.AbsolutePath;
                var json = path?.EndsWith("/fish", StringComparison.OrdinalIgnoreCase) == true
                    ? """
                      [
                        {"_id":"owned-fish","Sprite":"/assets/avatar-fish.webp","Species":"Clownfish","Description":"","Price":0,"Height":1,"Width":1,"FunFacts":[]},
                        {"_id":"locked-fish","Sprite":"/assets/locked-fish.webp","Species":"Pink Salmon","Description":"","Price":0,"Height":1,"Width":1,"FunFacts":[]}
                      ]
                      """
                    : path?.EndsWith("/item", StringComparison.OrdinalIgnoreCase) == true
                        ? """[{"_id":"locked-object","Sprite":"/assets/locked-object.webp","Name":"Locked shell","Description":"","Price":0,"GridSpace":"1x1"}]"""
                        : """{"_id":"owned-fish","Sprite":"/assets/avatar-fish.webp","Species":"Clownfish","Description":"","Price":0,"Height":1,"Width":1,"FunFacts":[]}""";
                return System.Threading.Tasks.Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) {
                    Content = new StringContent(json, Encoding.UTF8, "application/json")
                });
            }
        }
    }
}
