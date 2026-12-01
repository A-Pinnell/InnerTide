namespace Inner_Tide.Services {
    public static class ProfileAvatarColours {
        public static bool IsValidHexColor(string? color) {
            return color is { Length: 7 }
                && color[0] == '#'
                && color.Skip(1).All(Uri.IsHexDigit);
        }

        public static string Darken(string color) {
            if (!IsValidHexColor(color)) {
                throw new ArgumentException("Profile avatar colors must be six-digit hexadecimal values.", nameof(color));
            }

            var red = (int)Math.Round(Convert.ToInt32(color.Substring(1, 2), 16) * 0.55);
            var green = (int)Math.Round(Convert.ToInt32(color.Substring(3, 2), 16) * 0.55);
            var blue = (int)Math.Round(Convert.ToInt32(color.Substring(5, 2), 16) * 0.55);
            return $"#{red:X2}{green:X2}{blue:X2}";
        }
    }
}
