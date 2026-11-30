using Inner_Tide.Controllers;
using Inner_Tide.Data;
using Inner_Tide.Models;
using Inner_Tide.ViewModels;

using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.ViewFeatures;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Diagnostics;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using Moq;
using System.Net;
using System.Security.Claims;
using System.Text;
using System.Text.Json;

namespace Inner_TideMVCTest {
    [TestClass]
    public class UsersControllerTests {
        private ApplicationDbContext _context;
        private UsersController controller;

        private Mock<UserManager<User>> _userManagerMock;
        private Mock<SignInManager<User>> _signInManagerMock;

        private Mock<UserManager<User>> GetMockUserManager() {
            var store = new Mock<IUserStore<User>>();

            return new Mock<UserManager<User>>(store.Object, null, null, null, null, null, null, null, null);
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

            var testUser = new User { Id = "1", UserName = "TestUser", Email = "test@test.com", CoinCount = 0};

            _userManagerMock.Setup(x => x.GetUserAsync(It.IsAny<ClaimsPrincipal>())).ReturnsAsync(testUser);

            controller = new UsersController(
                _signInManagerMock.Object,
                _userManagerMock.Object,
                _context,
                new HttpClient(new StubProfileAvatarHttpMessageHandler()),
                NullLogger<UsersController>.Instance);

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

        #endregion

        #region Skip setup quiz

        [TestMethod]
        public async System.Threading.Tasks.Task SkipSetupQuizGeneratesRandomAnswersAndReturnsResults() {
            _userManagerMock
                .Setup(manager => manager.UpdateAsync(It.IsAny<User>()))
                .ReturnsAsync(IdentityResult.Success);
            _context.Questions.AddRange(
                new Question { QuestionId = 1, QuestionTitle = "How is your sleep?", CategoryTag = "Sleep", DisplayOrder = 1 },
                new Question { QuestionId = 2, QuestionTitle = "How is your hydration?", CategoryTag = "Hydration", DisplayOrder = 2 });
            await _context.SaveChangesAsync();

            var result = await controller.SkipSetupQuiz();

            Assert.IsInstanceOfType(result, typeof(ViewResult));
            Assert.AreEqual("SetupQuizResults", ((ViewResult)result).ViewName);
            var answers = await _context.QuizQuestions
                .Where(answer => answer.UserId == "1")
                .ToListAsync();
            Assert.AreEqual(2, answers.Count);
            Assert.IsTrue(answers.All(answer => answer.AnswerValue is >= 1 and <= 5));
            Assert.AreEqual(1, await _context.UserCategoryValues.CountAsync(values => values.UserId == "1"));
            _userManagerMock.Verify(
                manager => manager.UpdateAsync(It.Is<User>(user => user.FirstTimeLogin)),
                Times.Once);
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
        public async System.Threading.Tasks.Task RegisterRedirectsWhenCreateSucceeds() {
            // Arrange
            _userManagerMock.Setup(x => x.CreateAsync(It.IsAny<User>(), It.IsAny<string>())).ReturnsAsync(IdentityResult.Success);

            var model = new AccountViewModel {
                Register = new RegisterViewModel {
                    UserName = "TestUser",
                    Email = "test@test.com",
                    Password = "Test1234!"
                }
            };

            // Act
            var result = await controller.Register(model);

            // Assert
            Assert.IsInstanceOfType(result, typeof(RedirectToActionResult));

            var redirectResult = (RedirectToActionResult)result;

            Assert.AreEqual("Welcome", redirectResult.ActionName);
        }

        [TestMethod]
        public async System.Threading.Tasks.Task RegisterReturnsIndexWhenCreateFails() {
            // Arrange
            _userManagerMock.Setup(x => x.CreateAsync(It.IsAny<User>(), It.IsAny<string>()))
                            .ReturnsAsync(IdentityResult.Failed(new IdentityError { Description = "Username already exists" }));

            var model = new AccountViewModel {
                Register = new RegisterViewModel {
                    UserName = "TestUser",
                    Email = "test@test.com",
                    Password = "Test1234!"
                }
            };

            // Act
            var result = (ViewResult)await controller.Register(model);

            // Assert
            Assert.AreEqual("Index", result.ViewName);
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
            Assert.AreEqual("VerifyEmail",result.ViewName);
        }

        #endregion

        #region ChangePassword

        [TestMethod]
        public void ChangePasswordLoadsView() {
            var result =
                (ViewResult)controller.ChangePassword("test@test.com");

            Assert.AreEqual(
                typeof(ChangePasswordViewModel),
                result.Model.GetType());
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
                return System.Threading.Tasks.Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK) {
                    Content = new StringContent(
                        """{"_id":"owned-fish","Sprite":"/assets/avatar-fish.webp","Species":"Clownfish","Description":"","Price":0,"Height":1,"Width":1,"FunFacts":[]}""",
                        Encoding.UTF8,
                        "application/json")
                });
            }
        }
    }
}
