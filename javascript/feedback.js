
/* =========================================================
   PHOTOGrill — FEEDBACK SYSTEM
========================================================= */

document.addEventListener("DOMContentLoaded", () => {

    const submitBtn = document.getElementById("submit");
    const nameInput = document.getElementById("user_name");
    const emailInput = document.getElementById("email");
    const feedbackInput = document.getElementById("feedback");
    const statusMessage = document.getElementById("feedback_status");

    const SCRIPT_URL = "https://script.google.com/macros/s/AKfycbyIMzdXqLb2bxog_A0AV4W7pLwmwre5OPMH94ePATXSIAeC35L0vmqimIlrnFfjGQeG/exec";

    if (!submitBtn) return;

    submitBtn.addEventListener("click", async () => {

        const name = nameInput.value.trim();
        const email = emailInput.value.trim();
        const message = feedbackInput.value.trim();

        // Validate fields
        if (!name || !email || !message) {
            statusMessage.textContent = "Please fill in all fields.";
            return;
        }

        if (!emailInput.checkValidity()) {
            statusMessage.textContent = "Please enter a valid email address.";
            return;
        }

        if (name.length > 100 || email.length > 254 || message.length > 5000) {
            statusMessage.textContent = "Your feedback is too long.";
            return;
        }

        // Disable button while submitting
        submitBtn.disabled = true;
        submitBtn.textContent = "Submitting...";
        statusMessage.textContent = "";

        const feedbackData = {
            name: name,
            email: email,
            message: message,
            subject: "PhotoGrill Feedback",
            website: document.getElementById("feedback_website").value
        };

        try {

            await fetch(SCRIPT_URL, {
                method: "POST",
                headers: {
                    "Content-Type": "text/plain;charset=utf-8"
                },
                body: JSON.stringify(feedbackData)
            });

            statusMessage.textContent =
                "Your feedback has been sent. Thank you!";

            nameInput.value = "";
            emailInput.value = "";
            feedbackInput.value = "";

        } catch (error) {

            console.error("Feedback submission error:", error);

            statusMessage.textContent =
                "Unable to submit feedback. Please try again.";

        } finally {

            submitBtn.disabled = false;
            submitBtn.textContent = "Submit Feedback";

        }

    });

});
