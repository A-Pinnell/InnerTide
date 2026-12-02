namespace Inner_Tide.ViewModels {
    public class ProfileAvatarViewModel {
        public string? ItemType { get; set; }

        public string? ItemId { get; set; }

        public string? BackgroundColor { get; set; }
    }

    public sealed class ProfileAvatarOptionViewModel {
        public string Type { get; set; } = "";

        public string ItemId { get; set; } = "";

        public string Name { get; set; } = "";

        public string Sprite { get; set; } = "";

        public bool IsLocked { get; set; }

        public int? RequiredLevel { get; set; }
    }
}
