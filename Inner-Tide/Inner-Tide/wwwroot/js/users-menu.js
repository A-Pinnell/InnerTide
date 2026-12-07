// Login page startup video, music, and authentication transitions.
function publishDevelopmentRegistrationCode(code) {
    if (typeof code !== "string" || !/^\d{4}$/.test(code)) return;

    window.innerTideDeveloperRegistrationCode = code;
    window.dispatchEvent(new CustomEvent("innerTide:registration-code-sent", {
        detail: { code }
    }));
}

if (
    document.querySelector("#startup-video") &&
    document.querySelector("#startup-video-player") &&
    document.querySelector("#login-music") &&
    document.querySelector(".auth-panel") &&
    document.querySelector("#registerContainer") &&
    document.querySelector("#loginContainer")
) {
    const loginMusic = registerAudioPlayer(document.querySelector("#login-music"), "music");
    let authEntranceTimeout;

    function completeAuthEntrance() {
        window.clearTimeout(authEntranceTimeout);
        document.body.classList.add("auth-entry-complete");
    }

    function startAuthEntrance() {
        if (
            document.body.classList.contains("auth-error-page") ||
            document.body.classList.contains("auth-entry-complete")
        ) return;

        document.body.classList.add("auth-entry-transition");
        authEntranceTimeout = window.setTimeout(completeAuthEntrance, 1300);
    }

    function startLoginMusic() {
        if (!startupSequenceFinished) return;
        document.removeEventListener("pointerdown", startLoginMusic);
        document.removeEventListener("keydown", startLoginMusic);
        loginMusic.play().catch(error => {
            if (error.name === "NotAllowedError") {
                document.addEventListener("pointerdown", startLoginMusic, { once: true });
                document.addEventListener("keydown", startLoginMusic, { once: true });
                return;
            }
            console.error("Unable to play login music.", error);
        });
    }

    const startupVideoOverlay = document.querySelector("#startup-video");
    const startupVideoPlayer = registerVideoPlayer(document.querySelector("#startup-video-player"));

    // Keep the startup video non-interactive: hide native controls and immediately
    // resume playback if the browser or an input action pauses it.
    startupVideoPlayer.controls = false;
    startupVideoPlayer.removeAttribute("controls");
    startupVideoPlayer.setAttribute("disablepictureinpicture", "");
    startupVideoPlayer.setAttribute("playsinline", "");
    startupVideoPlayer.addEventListener("contextmenu", event => event.preventDefault());
    startupVideoPlayer.addEventListener("pause", () => {
        if (
            !startupSequenceFinished &&
            !startupVideoPlayer.ended &&
            startupVideoPlayer.currentSrc &&
            document.visibilityState === "visible"
        ) {
            startupVideoPlayer.play().catch(error => {
                console.error("Unable to keep startup video playing.", error);
            });
        }
    });

    startupVideoPlayer.muted = true;
    const firstBoot = sessionStorage.getItem("innerTide.booted") !== "true";
    const startupVideos = firstBoot
        ? ["../vid/Stallion.mp4", "../vid/Intro.mp4"]
        : ["../vid/Stallion.mp4"];
    let startupVideoIndex = 0;
    let startupSequenceFinished = false;

    sessionStorage.setItem("innerTide.booted", "true");

    function enableStartupVideoAudio() {
        startupVideoPlayer.muted = false;
        document.removeEventListener("pointerdown", enableStartupVideoAudio);
        document.removeEventListener("keydown", enableStartupVideoAudio);
    }

    document.addEventListener("pointerdown", enableStartupVideoAudio);
    document.addEventListener("keydown", enableStartupVideoAudio);

    function resumeStartupVideo() {
        if (
            !startupSequenceFinished &&
            startupVideoIndex < startupVideos.length &&
            document.visibilityState === "visible" &&
            startupVideoPlayer.paused &&
            !startupVideoPlayer.ended &&
            startupVideoPlayer.currentSrc
        ) {
            startupVideoPlayer.play().catch(error => {
                console.error("Unable to resume startup video.", error);
            });
        }
    }
    document.addEventListener("visibilitychange", resumeStartupVideo);

    function playStartupVideo() {
        if (startupVideoIndex >= startupVideos.length) {
            startupSequenceFinished = true;
            document.removeEventListener("visibilitychange", resumeStartupVideo);
            document.removeEventListener("pointerdown", enableStartupVideoAudio);
            document.removeEventListener("keydown", enableStartupVideoAudio);
            startupVideoOverlay.classList.add("is-finished");
            window.setTimeout(() => startupVideoOverlay.remove(), 450);
            startLoginMusic();
            startAuthEntrance();
            return;
        }

        let hasAdvanced = false;
        const advance = () => {
            if (hasAdvanced) return;
            hasAdvanced = true;
            startupVideoPlayer.removeEventListener("ended", advance);
            startupVideoPlayer.removeEventListener("error", advance);
            startupVideoIndex += 1;
            playStartupVideo();
        };

        startupVideoPlayer.addEventListener("ended", advance);
        startupVideoPlayer.addEventListener("error", advance);
        startupVideoPlayer.src = startupVideos[startupVideoIndex];
        startupVideoPlayer.load();
        startupVideoPlayer.play().catch(error => {
            console.error("Unable to autoplay startup video.", error);
        });
    }

    const skipStartupVideo = new URLSearchParams(window.location.search).get("skipStartupVideo") === "true";
    if (document.body.classList.contains("auth-error-page") || skipStartupVideo) {
        startupSequenceFinished = true;
        document.removeEventListener("visibilitychange", resumeStartupVideo);
        document.removeEventListener("pointerdown", enableStartupVideoAudio);
        document.removeEventListener("keydown", enableStartupVideoAudio);
        startupVideoPlayer.pause();
        startupVideoPlayer.removeAttribute("src");
        startupVideoOverlay.remove();
        startLoginMusic();
        startAuthEntrance();
    } else {
        playStartupVideo();
    }

    const authPanel = document.querySelector(".auth-panel");
    const authViews = {
        register: document.querySelector("#registerContainer"),
        login: document.querySelector("#loginContainer")
    };
    const usersPromo = document.querySelector(".users-promo");
    let authTransitionTimeout;
    let authEnterTimeout;

    function transitionAuthPageToWelcome() {
        const activeView = Object.values(authViews).find(view => !view.hidden);
        const fieldset = activeView?.querySelector("fieldset");
        if (!(fieldset instanceof HTMLFieldSetElement) || !(usersPromo instanceof HTMLElement)) {
            throw new Error("The auth-to-welcome transition requires the active fieldset and promo panel.");
        }

        return new Promise(resolve => {
            const pendingAnimations = new Map([
                [fieldset, "auth-fieldset-exit"],
                [usersPromo, "auth-promo-exit"]
            ]);
            const finish = () => {
                document.body.removeEventListener("animationend", onAnimationEnd);
                window.clearTimeout(fallbackTimeout);
                resolve();
            };
            const onAnimationEnd = event => {
                if (pendingAnimations.get(event.target) !== event.animationName) return;
                pendingAnimations.delete(event.target);
                if (pendingAnimations.size === 0) finish();
            };

            document.body.addEventListener("animationend", onAnimationEnd);
            const fallbackTimeout = window.setTimeout(finish, 1200);
            document.body.classList.add("auth-leaving-to-welcome");
        });
    }
    window.transitionAuthPageToWelcome = transitionAuthPageToWelcome;

    function setAuthPanelHeight(view) {
        authPanel.style.height = `${view.scrollHeight}px`;
    }

    function clearAuthErrors() {
        if (document.body.classList.contains("auth-error-page")) {
            completeAuthEntrance();
        }
        authPanel.querySelectorAll(".auth-error").forEach(error => error.replaceChildren());
        authPanel.querySelectorAll(".field-validation-error").forEach(error => {
            error.classList.remove("field-validation-error");
            error.classList.add("field-validation-valid");
        });
        authPanel.querySelectorAll(".input-validation-error").forEach(input => {
            input.classList.remove("input-validation-error");
        });
        document.body.classList.remove("auth-error-page");
    }

    document.body.classList.add("auth-transition-ready");
    const activeAuthView = Object.values(authViews).find(view => !view.hidden);
    if (activeAuthView) {
        activeAuthView.classList.add("is-active");
        setAuthPanelHeight(activeAuthView);
    }
    if ("ResizeObserver" in window) {
        const authResizeObserver = new ResizeObserver(() => {
            const activeView = Object.values(authViews).find(view => view.classList.contains("is-active"));
            if (activeView) setAuthPanelHeight(activeView);
        });
        Object.values(authViews).forEach(view => authResizeObserver.observe(view));
    }

    const loginForm = document.querySelector("#loginContainer form");
    const loginSubmitButton = loginForm?.querySelector(".auth-submit");
    const loginProcessingOverlay = document.querySelector("#loginProcessingOverlay");
    const registerForm = document.querySelector("#registerContainer form");
    const registerSubmitButton = registerForm?.querySelector(".auth-submit");
    const registerPasswordInput = registerForm?.querySelector('[name="Register.Password"]');
    const passwordRequirementItems = registerForm
        ? [...registerForm.querySelectorAll("[data-password-rule]")]
        : [];

    function updatePasswordRequirements() {
        const password = registerPasswordInput?.value ?? "";
        const requirements = {
            length: password.length >= 6,
            uppercase: /[A-Z]/.test(password),
            lowercase: /[a-z]/.test(password),
            digit: /\d/.test(password),
            special: /[^A-Za-z0-9]/.test(password)
        };

        passwordRequirementItems.forEach(item => {
            const met = requirements[item.dataset.passwordRule] === true;
            const checkbox = item.querySelector('input[type="checkbox"]');
            item.classList.toggle("is-met", met);
            if (checkbox) checkbox.checked = met;
        });
    }

    registerPasswordInput?.addEventListener("input", updatePasswordRequirements);
    updatePasswordRequirements();

    registerForm?.addEventListener("submit", async event => {
        event.preventDefault();

        if (registerSubmitButton?.disabled || !registerForm.reportValidity()) return;
        if (!registerSubmitButton) {
            throw new Error("The registration form requires a submit button.");
        }

        playElementsTransitionSound("out");
        clearAuthErrors();
        registerSubmitButton.disabled = true;
        registerSubmitButton.textContent = "Sending code...";

        try {
            const response = await fetch(registerForm.action, {
                method: registerForm.method.toUpperCase(),
                headers: {
                    "Accept": "application/json",
                    "X-Requested-With": "XMLHttpRequest"
                },
                body: new FormData(registerForm),
                credentials: "same-origin"
            });
            const result = await response.json();

            if (!response.ok) {
                showRegistrationErrors(result.errors);
                return;
            }
            if (
                result.success !== true ||
                typeof result.email !== "string" ||
                typeof result.challengeId !== "string"
            ) {
                throw new Error("The registration response did not contain a verification challenge.");
            }
            publishDevelopmentRegistrationCode(result.developmentCode);

            const registrationCodeDialog = document.querySelector("#registrationCodeDialog");
            const registrationCodeInput = registrationCodeDialog?.querySelector("#registrationCode");
            const registrationCodeEmail = registrationCodeDialog?.querySelector(".registration-code-message strong");
            const registrationChallengeInputs = registrationCodeDialog?.querySelectorAll('input[name="challengeId"]');
            if (!registrationCodeDialog || !registrationCodeInput || !registrationCodeEmail || !registrationChallengeInputs?.length) {
                throw new Error("The registration verification dialog is missing required fields.");
            }

            registrationCodeInput.value = "";
            registrationCodeEmail.textContent = result.email;
            registrationChallengeInputs.forEach(input => {
                input.value = result.challengeId;
            });
            registrationCodeDialog.showModal();
            startRegistrationResendCountdown(registrationCodeDialog);
            registrationCodeInput.focus();
        } catch (error) {
            console.error("Could not request an account verification code.", error);
            showRegistrationErrors({
                "Register.Email": ["We couldn't request a verification code. Check your connection and try again."]
            });
        } finally {
            registerSubmitButton.disabled = false;
            registerSubmitButton.textContent = "Register";
        }
    });

    function showRegistrationErrors(errors) {
        clearAuthErrors();
        let displayedError = false;

        for (const [field, messages] of Object.entries(errors ?? {})) {
            const errorElement = Array.from(registerForm.querySelectorAll("[data-valmsg-for]"))
                .find(element => element.dataset.valmsgFor === field);
            if (!errorElement) continue;

            errorElement.textContent = Array.isArray(messages) ? messages.join(" ") : String(messages);
            errorElement.classList.remove("field-validation-valid");
            errorElement.classList.add("field-validation-error");
            const input = Array.from(registerForm.elements).find(element => element.name === field);
            input?.classList.add("input-validation-error");
            displayedError = true;
        }

        if (!displayedError) {
            const emailError = Array.from(registerForm.querySelectorAll("[data-valmsg-for]"))
                .find(element => element.dataset.valmsgFor === "Register.Email");
            if (emailError) {
                emailError.textContent = "Registration could not be completed. Please try again.";
                emailError.classList.remove("field-validation-valid");
                emailError.classList.add("field-validation-error");
            }
        }

        document.body.classList.add("auth-error-page");
    }

    function showLoginErrors(errors) {
        clearAuthErrors();
        let displayedError = false;

        for (const [field, messages] of Object.entries(errors ?? {})) {
            const errorElement = Array.from(loginForm.querySelectorAll("[data-valmsg-for]"))
                .find(element => element.dataset.valmsgFor === field);
            if (!errorElement) continue;

            errorElement.textContent = Array.isArray(messages) ? messages.join(" ") : String(messages);
            errorElement.classList.remove("field-validation-valid");
            errorElement.classList.add("field-validation-error");
            const input = Array.from(loginForm.elements).find(element => element.name === field);
            input?.classList.add("input-validation-error");
            displayedError = true;
        }

        if (!displayedError) {
            const errorElement = Array.from(loginForm.querySelectorAll("[data-valmsg-for]"))
                .find(element => element.dataset.valmsgFor === "Login.Password");
            if (errorElement) {
                errorElement.textContent = "Email or Password is Incorrect";
                errorElement.classList.remove("field-validation-valid");
                errorElement.classList.add("field-validation-error");
            }
        }

        document.body.classList.add("auth-error-page");
    }

    loginForm?.addEventListener("submit", async event => {
        event.preventDefault();
        if (loginSubmitButton?.disabled) {
            return;
        }

        if (!loginForm.reportValidity()) return;
        if (!loginSubmitButton || !loginProcessingOverlay) {
            throw new Error("The login form requires a submit button and processing overlay.");
        }

        playElementsTransitionSound("out");
        loginSubmitButton.disabled = true;
        loginProcessingOverlay.hidden = false;
        let navigationStarted = false;
        try {
            const response = await fetch(loginForm.action, {
                method: loginForm.method.toUpperCase(),
                headers: {
                    "Accept": "application/json",
                    "X-Requested-With": "XMLHttpRequest"
                },
                body: new FormData(loginForm),
                credentials: "same-origin"
            });
            const result = await response.json();

            if (!response.ok) {
                showLoginErrors(result.errors);
                return;
            }
            if (result.success !== true || typeof result.redirectUrl !== "string") {
                throw new Error("The login response did not contain a destination.");
            }

            if (result.transitionToWelcome === true) {
                loginProcessingOverlay.hidden = true;
                await transitionAuthPageToWelcome();
            }
            navigationStarted = true;
            window.location.assign(result.redirectUrl);
        } catch (error) {
            console.error("Could not sign in.", error);
            showLoginErrors({
                "Login.Password": ["We couldn't sign you in. Check your connection and try again."]
            });
        } finally {
            if (!navigationStarted) {
                loginSubmitButton.disabled = false;
                loginProcessingOverlay.hidden = true;
            }
        }
    });

    document.querySelectorAll("[data-auth-view]").forEach(link => {
        link.addEventListener("click", event => {
            event.preventDefault();
            const nextView = authViews[link.dataset.authView];
            const currentView = Object.values(authViews).find(view => view.classList.contains("is-active"));

            if (!nextView || !currentView || nextView === currentView) return;

            playSideNavigationSound(currentView === authViews.register ? "left" : "right");
            clearAuthErrors();
            window.clearTimeout(authTransitionTimeout);
            window.clearTimeout(authEnterTimeout);
            Object.values(authViews).forEach(view => {
                if (view !== currentView && view !== nextView) {
                    view.hidden = true;
                    view.classList.remove(
                        "is-active", "is-entering", "is-leaving",
                        "is-entering-from-left", "is-entering-from-right",
                        "is-leaving-to-left", "is-leaving-to-right"
                    );
                }
            });

            const direction = currentView === authViews.register ? "left" : "right";
            const enterDirection = direction === "left" ? "right" : "left";
            nextView.hidden = false;
            nextView.inert = false;
            nextView.classList.remove("is-leaving", "is-leaving-to-left", "is-leaving-to-right");
            nextView.classList.add("is-entering", `is-entering-from-${enterDirection}`);
            void nextView.offsetWidth;

            currentView.classList.remove("is-active", "is-entering", "is-entering-from-left", "is-entering-from-right");
            currentView.classList.add("is-leaving", `is-leaving-to-${direction}`);
            currentView.inert = true;
            nextView.classList.add("is-active");
            setAuthPanelHeight(nextView);

            authEnterTimeout = window.setTimeout(() => nextView.classList.remove(
                "is-entering", "is-entering-from-left", "is-entering-from-right"
            ), 20);

            authTransitionTimeout = window.setTimeout(() => {
                currentView.hidden = true;
                currentView.inert = false;
                currentView.classList.remove("is-leaving", "is-leaving-to-left", "is-leaving-to-right");
            }, 520);
        });
    });
}

let registrationResendTimer;
function startRegistrationResendCountdown(dialog) {
    const resendButton = dialog.querySelector("[data-resend-code]");
    if (!resendButton) {
        throw new Error("The registration dialog requires a resend button.");
    }

    window.clearInterval(registrationResendTimer);
    const configuredSeconds = Number(dialog.dataset.resendCooldownSeconds);
    if (!Number.isInteger(configuredSeconds) || configuredSeconds < 1) {
        throw new Error("The registration resend cooldown is invalid.");
    }

    let remainingSeconds = configuredSeconds;
    resendButton.disabled = true;
    resendButton.textContent = `Resend code in ${remainingSeconds}s`;

    registrationResendTimer = window.setInterval(() => {
        remainingSeconds -= 1;
        if (remainingSeconds <= 0) {
            window.clearInterval(registrationResendTimer);
            resendButton.disabled = false;
            resendButton.textContent = "Resend verification code";
            return;
        }

        resendButton.textContent = `Resend code in ${remainingSeconds}s`;
    }, 1000);
}

const registrationCodeDialog = document.querySelector("#registrationCodeDialog");
if (registrationCodeDialog) {
    const registrationCodeInput = registrationCodeDialog.querySelector("#registrationCode");
    const registrationCodeForm = registrationCodeDialog.querySelector(".registration-code-form");
    const registrationCodeError = registrationCodeDialog.querySelector("[data-registration-code-error]");
    const closeRegistrationCodeButton = registrationCodeDialog.querySelector("[data-close-registration-code]");
    const resendCodeForm = registrationCodeDialog.querySelector(".registration-code-resend-form");
    const resendCodeButton = registrationCodeDialog.querySelector("[data-resend-code]");
    const resendStatus = registrationCodeDialog.querySelector("[data-resend-status]");

    publishDevelopmentRegistrationCode(registrationCodeDialog.dataset.developmentCode);
    closeRegistrationCodeButton?.addEventListener("click", () => registrationCodeDialog.close());
    registrationCodeDialog.addEventListener("close", () => {
        if (registrationCodeError) {
            registrationCodeError.textContent = "";
            registrationCodeError.hidden = true;
        }
    });
    registrationCodeInput?.addEventListener("input", () => {
        registrationCodeInput.value = registrationCodeInput.value.replace(/\D/g, "").slice(0, 4);
    });

    registrationCodeForm?.addEventListener("submit", async event => {
        event.preventDefault();
        if (!registrationCodeForm.reportValidity()) return;

        const verifyButton = registrationCodeForm.querySelector('button[type="submit"]');
        if (!verifyButton || !registrationCodeError || !registrationCodeInput) {
            throw new Error("The registration verification form is missing required controls.");
        }

        verifyButton.disabled = true;
        registrationCodeError.hidden = true;
        try {
            const response = await fetch(registrationCodeForm.action, {
                method: registrationCodeForm.method.toUpperCase(),
                headers: {
                    "Accept": "application/json",
                    "X-Requested-With": "XMLHttpRequest"
                },
                body: new FormData(registrationCodeForm),
                credentials: "same-origin"
            });
            const result = await response.json();

            if (!response.ok) {
                registrationCodeError.textContent = result.message || "That code could not be verified. Please try again.";
                registrationCodeError.hidden = false;
                registrationCodeInput.value = "";
                registrationCodeInput.focus();
                return;
            }
            if (result.success !== true || typeof result.redirectUrl !== "string") {
                throw new Error("The registration verification response did not contain a destination.");
            }

            window.clearInterval(registrationResendTimer);
            registrationCodeDialog.close();
            await window.transitionAuthPageToWelcome();
            window.location.assign(result.redirectUrl);
        } catch (error) {
            console.error("Could not verify the registration code.", error);
            registrationCodeError.textContent = "We couldn't verify the code. Check your connection and try again.";
            registrationCodeError.hidden = false;
        } finally {
            verifyButton.disabled = false;
        }
    });

    resendCodeForm?.addEventListener("submit", async event => {
        event.preventDefault();
        if (!resendCodeButton || resendCodeButton.disabled) return;

        resendCodeButton.disabled = true;
        if (resendStatus) resendStatus.textContent = "Sending another code...";
        try {
            const response = await fetch(resendCodeForm.action, {
                method: resendCodeForm.method.toUpperCase(),
                headers: {
                    "Accept": "application/json",
                    "X-Requested-With": "XMLHttpRequest"
                },
                body: new FormData(resendCodeForm),
                credentials: "same-origin"
            });
            const result = await response.json();
            if (!response.ok || result.success !== true) {
                if (resendStatus) {
                    resendStatus.textContent = result.message || "We couldn't resend the code. Please try again.";
                }
                return;
            }

            publishDevelopmentRegistrationCode(result.developmentCode);
            if (resendStatus) resendStatus.textContent = result.message;
        } catch (error) {
            console.error("Could not resend the account verification code.", error);
            if (resendStatus) {
                resendStatus.textContent = "We couldn't resend the code. Check your connection and try again.";
            }
        } finally {
            startRegistrationResendCountdown(registrationCodeDialog);
        }
    });

    if (registrationCodeDialog.dataset.openOnLoad === "true") {
        registrationCodeDialog.showModal();
        registrationCodeInput?.focus();
        startRegistrationResendCountdown(registrationCodeDialog);
    }
}

if (document.body.classList.contains("onboarding-page")) {
    const welcomeMusic = document.querySelector("#welcome-music");
    const welcomeScreen = document.querySelector("#welcomeScreen");
    const setupChoiceScreen = document.querySelector("#setupChoiceScreen");
    const onboardingNext = document.querySelector("#onboardingNext");
    const setupQuizCard = setupChoiceScreen?.querySelector(".onboarding-quiz-card");

    if (!welcomeMusic || !welcomeScreen || !setupChoiceScreen || !onboardingNext || !setupQuizCard) {
        throw new Error("The first-time welcome flow requires both screens and their navigation controls.");
    }

    welcomeScreen.classList.add("is-active");

    const startWelcomeMusic = () => {
        welcomeMusic.play().then(() => {
            document.removeEventListener("pointerdown", startWelcomeMusic);
            document.removeEventListener("keydown", startWelcomeMusic);
        }).catch(error => {
            if (error.name !== "NotAllowedError") {
                console.error("Unable to play welcome music.", error);
            }
        });
    };
    startWelcomeMusic();
    document.addEventListener("pointerdown", startWelcomeMusic);
    document.addEventListener("keydown", startWelcomeMusic);

    onboardingNext.addEventListener("click", () => {
        playCoinChangeSound();
        onboardingNext.disabled = true;
        welcomeScreen.classList.add("is-leaving");

        const transitionDuration = 320;
        window.setTimeout(() => {
            welcomeScreen.hidden = true;
            welcomeScreen.classList.remove("is-active", "is-leaving");
            setupChoiceScreen.hidden = false;

            window.requestAnimationFrame(() => {
                window.requestAnimationFrame(() => {
                    setupChoiceScreen.classList.add("is-active");
                    window.setTimeout(() => setupQuizCard.focus(), transitionDuration);
                });
            });
        }, transitionDuration);
    });
}
