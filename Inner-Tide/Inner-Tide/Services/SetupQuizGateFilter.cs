using Inner_Tide.Models;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;

namespace Inner_Tide.Services {
    public sealed class SetupQuizGateFilter : IAsyncActionFilter {
        private readonly UserManager<User> userManager;

        public SetupQuizGateFilter(UserManager<User> userManager) {
            this.userManager = userManager;
        }

        public async System.Threading.Tasks.Task OnActionExecutionAsync(
            ActionExecutingContext context,
            ActionExecutionDelegate next) {
            var userPrincipal = context.HttpContext.User;
            if (userPrincipal.Identity?.IsAuthenticated != true
                || IsOnboardingAction(
                    Convert.ToString(context.RouteData.Values["controller"]),
                    Convert.ToString(context.RouteData.Values["action"]))) {
                await next();
                return;
            }

            var user = await userManager.GetUserAsync(userPrincipal);
            if (user == null || user.FirstTimeLogin) {
                await next();
                return;
            }

            if (HttpMethods.IsGet(context.HttpContext.Request.Method)
                || HttpMethods.IsHead(context.HttpContext.Request.Method)) {
                context.Result = new RedirectToActionResult(
                    "Welcome",
                    "Users",
                    new { setupRequired = true });
                return;
            }

            context.Result = new ContentResult {
                StatusCode = StatusCodes.Status403Forbidden,
                ContentType = "text/plain",
                Content = "Complete the setup quiz before accessing this page."
            };
        }

        private static bool IsOnboardingAction(string? controller, string? action) {
            if (string.Equals(controller, "DeveloperTools", StringComparison.OrdinalIgnoreCase)) {
                return string.Equals(action, "ResetToRegistration", StringComparison.OrdinalIgnoreCase);
            }

            if (string.Equals(controller, "Users", StringComparison.OrdinalIgnoreCase)) {
                return action?.ToUpperInvariant() is "WELCOME"
                    or "CHOOSESETUP"
                    or "SETUPQUIZ"
                    or "SKIPSETUPQUIZ"
                    or "FINISHSETUPQUIZ"
                    or "LOGOUT";
            }

            return string.Equals(controller, "Quiz", StringComparison.OrdinalIgnoreCase)
                && string.Equals(action, "SaveAnswer", StringComparison.OrdinalIgnoreCase);
        }
    }
}
