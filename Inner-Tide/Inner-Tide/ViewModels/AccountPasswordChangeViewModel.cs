using System.ComponentModel.DataAnnotations;

namespace Inner_Tide.ViewModels {
    public class AccountPasswordChangeViewModel {
        [Required(ErrorMessage = "Enter your current password.")]
        [DataType(DataType.Password)]
        public string CurrentPassword { get; set; } = "";

        [Required(ErrorMessage = "Enter a new password.")]
        [Compare(nameof(ConfirmNewPassword), ErrorMessage = "The new passwords do not match.")]
        [DataType(DataType.Password)]
        public string NewPassword { get; set; } = "";

        [Required(ErrorMessage = "Confirm your new password.")]
        [DataType(DataType.Password)]
        public string ConfirmNewPassword { get; set; } = "";
    }
}
