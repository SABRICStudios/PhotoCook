document.addEventListener("DOMContentLoaded", () => {
    const menuButton = document.getElementById("mobile-menu-btn");
    const navigation = document.getElementById("top-navigation");

    if (!menuButton || !navigation) {
        console.error("Navigation elements not found.");
        return;
    }

    menuButton.addEventListener("click", () => {
        const isOpen = navigation.classList.toggle("active");

        menuButton.textContent = isOpen ? "✕" : "☰";
        menuButton.setAttribute("aria-expanded", String(isOpen));
    });

    navigation.querySelectorAll("a").forEach(link => {
        link.addEventListener("click", () => {
            navigation.classList.remove("active");
            menuButton.textContent = "☰";
            menuButton.setAttribute("aria-expanded", "false");
        });
    });
});