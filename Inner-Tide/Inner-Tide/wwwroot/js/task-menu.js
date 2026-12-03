const levelUpSound = registerAudioPlayer(
    new Audio(new URL("/sfx/levelup.mp3", document.baseURI).pathname),
    "sfx"
);
const creditsHorseSound = registerAudioPlayer(
    new Audio(new URL("/sfx/horse.mp3", document.baseURI).pathname),
    "sfx"
);
const taskMenuMusicPlayer = registerAudioPlayer(
    document.querySelector("#task-menu-music"),
    "music"
);
const aquariumListMusicPlayer = registerAudioPlayer(
    document.querySelector("#aquarium-list-music"),
    "music"
);
const musicCreditsButton = document.querySelector("#musicCreditsButton");
const musicCreditsDialog = document.querySelector("#musicCreditsDialog");
const musicCreditsCloseButton = document.querySelector("#musicCreditsCloseButton");
const musicCreditAudios = Array.from(musicCreditsDialog.querySelectorAll(".music-credit-audio"));
if (taskMenuMusicPlayer && !window.resumeTaskMenuMusicHandoff(taskMenuMusicPlayer)) {
    let taskMenuMusicStartPending = false;
    const removeTaskMenuMusicStartListeners = () => {
        document.removeEventListener("pointerdown", startTaskMenuMusic);
        document.removeEventListener("keydown", startTaskMenuMusic);
    };
    const startTaskMenuMusic = () => {
        if (!taskMenuMusicPlayer.paused) {
            removeTaskMenuMusicStartListeners();
            return;
        }
        if (taskMenuMusicStartPending) return;
        taskMenuMusicStartPending = true;
        taskMenuMusicPlayer.play().then(() => {
            taskMenuMusicStartPending = false;
            removeTaskMenuMusicStartListeners();
        }).catch(error => {
            taskMenuMusicStartPending = false;
            if (error.name !== "NotAllowedError") {
                removeTaskMenuMusicStartListeners();
                console.error("Unable to play task menu music.", error);
            }
        });
    };

    document.addEventListener("pointerdown", startTaskMenuMusic);
    document.addEventListener("keydown", startTaskMenuMusic);
    startTaskMenuMusic();
}

function playAquariumListMusic() {
    taskMenuMusicPlayer?.pause();
    if (!aquariumListMusicPlayer) return;

    aquariumListMusicPlayer.currentTime = 0;
    aquariumListMusicPlayer.play().catch(error => {
        if (error.name === "NotAllowedError") {
            if (aquariumListMusicRetryHandler) return;
            const retry = () => {
                if (aquariumSelector?.hidden) return;
                document.removeEventListener("pointerdown", retry);
                document.removeEventListener("keydown", retry);
                aquariumListMusicRetryHandler = null;
                aquariumListMusicPlayer.play().catch(retryError => {
                    console.error("Unable to play aquarium list music.", retryError);
                });
            };
            aquariumListMusicRetryHandler = retry;
            document.addEventListener("pointerdown", retry);
            document.addEventListener("keydown", retry);
            return;
        }
        console.error("Unable to play aquarium list music.", error);
    });
}

function playCreditsHorseSound() {
    creditsHorseSound.pause();
    creditsHorseSound.currentTime = 0;
    creditsHorseSound.play().catch(error => {
        console.error("Unable to play the credits horse sound.", error);
    });
}

let aquariumListMusicRetryHandler = null;

function stopAquariumListMusic(resumeTaskMenu = false) {
    if (aquariumListMusicRetryHandler) {
        document.removeEventListener("pointerdown", aquariumListMusicRetryHandler);
        document.removeEventListener("keydown", aquariumListMusicRetryHandler);
        aquariumListMusicRetryHandler = null;
    }
    aquariumListMusicPlayer?.pause();
    if (aquariumListMusicPlayer) aquariumListMusicPlayer.currentTime = 0;
    if (resumeTaskMenu && taskMenuMusicPlayer) {
        taskMenuMusicPlayer.play().catch(error => {
            console.error("Unable to resume task menu music.", error);
        });
    }
}

let accountExitTransitionStarted = false;
const accountExitDialog = document.querySelector("#accountExitTransition");
const accountExitMessage = document.querySelector("#accountExitTransitionMessage");

async function playAccountExitTransition(message, destination) {
    if (!accountExitDialog || !accountExitMessage) {
        throw new Error("The account exit transition requires its dialog and message.");
    }
    if (accountExitTransitionStarted) return;

    const destinationUrl = new URL(destination, window.location.href);
    if (destinationUrl.origin !== window.location.origin) {
        throw new Error("The account exit destination must remain on this site.");
    }

    accountExitTransitionStarted = true;
    accountExitMessage.textContent = message;
    accountExitDialog.classList.remove("is-visible", "is-message-leaving", "is-leaving");
    accountExitDialog.showModal();
    window.requestAnimationFrame(() => accountExitDialog.classList.add("is-visible"));
    await new Promise(resolve => window.setTimeout(resolve, 650));
    await new Promise(resolve => window.setTimeout(resolve, 1200));
    accountExitDialog.classList.add("is-message-leaving");
    await new Promise(resolve => window.setTimeout(resolve, 450));
    accountExitDialog.classList.add("is-leaving");
    await new Promise(resolve => window.setTimeout(resolve, 500));
    window.location.assign(destinationUrl.href);
}

const taskCategoryIcons = {
    sleep: "Sleep.png",
    hydration: "Hydration.png",
    fitness: "Fitness.png",
    learning: "Learning.png",
    organization: "Organization.png",
    mood: "Mood.png",
    nutrition: "Nutrition.png",
    productivity: "Productivity.png",
    social: "Social.png",
    finance: "Organization.png",
    exploration: "Learning.png",
    habit: "Organization.png",
    hobby: "Productivity.png",
    wellness: "Fitness.png",
    creativity: "Learning.png"
};

function updateTaskTitleOverflow(title) {
    const content = title.firstElementChild;
    if (!content) return;

    title.classList.remove("is-overflowing");
    content.style.removeProperty("--task-title-scroll-distance");
    content.style.removeProperty("--task-title-scroll-duration");

    const distance = content.scrollWidth - title.clientWidth;
    if (distance > 1) {
        title.classList.add("is-overflowing");
        content.style.setProperty("--task-title-scroll-distance", `${distance}px`);
        content.style.setProperty("--task-title-scroll-duration", `${Math.max(5, distance / 30 + 4)}s`);
    }
}

async function showLevelRewardAfterSound(level, rewards) {
    let finishSound;
    const soundFinished = new Promise(resolve => {
        finishSound = resolve;
    });
    const onSoundEnd = () => finishSound();

    levelUpSound.addEventListener("ended", onSoundEnd, { once: true });
    levelUpSound.addEventListener("error", onSoundEnd, { once: true });
    try {
        levelUpSound.currentTime = 0;
        await levelUpSound.play();
        if (!levelUpSound.ended) {
            await soundFinished;
        }
    } catch (error) {
        console.error("Unable to play the level-up sound.", error);
    } finally {
        levelUpSound.removeEventListener("ended", onSoundEnd);
        levelUpSound.removeEventListener("error", onSoundEnd);
    }

    window.showLevelRewardPopup(level, rewards);
}

function waitForLevelProgressAnimation(element, previousProgress, progress) {
    if (!element || !Number.isFinite(previousProgress) || previousProgress === progress) {
        return Promise.resolve();
    }

    return new Promise(resolve => {
        let timeoutId;
        const finish = event => {
            if (event && (event.target !== element || event.propertyName !== "--level-progress")) return;
            window.clearTimeout(timeoutId);
            element.removeEventListener("transitionend", finish);
            resolve();
        };

        element.addEventListener("transitionend", finish);
        timeoutId = window.setTimeout(() => finish(), 350);
    });
}

function shinePlayerAvatar() {
    const avatar = document.querySelector(".avatar");
    if (!avatar) return;

    avatar.classList.remove("level-up-shine");
    void avatar.offsetWidth;
    const removeShine = event => {
        if (event.animationName !== "player-level-up-shine") return;
        avatar.classList.remove("level-up-shine");
        avatar.removeEventListener("animationend", removeShine);
    };
    avatar.addEventListener("animationend", removeShine);
    avatar.classList.add("level-up-shine");
}

function setAquariumPercent(percent) {
    const numericPercent = Number(percent);
    if (!Number.isFinite(numericPercent)) {
        throw new TypeError("Aquarium percentage must be a finite number.");
    }

    const value = Math.min(100, Math.max(0, Math.round(numericPercent)));
    aquariumStatus.dataset.percent = String(value);
    aquariumTank.style.setProperty("--water-level", `${value}%`);
    aquariumPercentLabel.textContent = `${value}%`;
    aquariumStatusMessage.textContent = value === 100
        ? "Aquarium complete!"
        : value >= 75
        ? "Almost complete!"
        : value >= 50
        ? "Halfway there!"
        : value >= 25
        ? "Your aquarium is growing!"
        : "Make your start!";
}

function showExperienceReward(amount) {
    const profileCard = document.querySelector(".player-card");
    if (!profileCard || !Number.isSafeInteger(amount) || amount <= 0) return;

    document.querySelector("#experienceRewardPopup")?.remove();

    const bounds = profileCard.getBoundingClientRect();
    const popup = document.createElement("div");
    popup.id = "experienceRewardPopup";
    popup.className = "experience-reward-popup";
    popup.style.left = `${bounds.left + bounds.width / 2}px`;
    popup.style.top = `${bounds.bottom + 8}px`;

    const value = document.createElement("span");
    value.textContent = `+${amount}`;
    const pearl = document.createElement("span");
    pearl.className = "experience-reward-pearl";
    popup.append(value, pearl);
    document.body.append(popup);

    window.setTimeout(() => popup.remove(), 1500);
}

function animateCoinReward(taskRow, amount) {
    if (typeof Element.prototype.animate !== "function") {
        return Promise.resolve(false);
    }

    const source = taskRow.querySelector(".task-reward").getBoundingClientRect();
    const target = coinCounter.getBoundingClientRect();
    const coinSize = 70;
    const sourceX = source.left + source.width / 2 - coinSize / 2;
    const sourceY = source.top + source.height / 2 - coinSize / 2;
    const targetX = target.left + target.width / 2 - coinSize / 2;
    const targetY = target.top + target.height / 2 - coinSize / 2;
    const spread = amount > 1 ? Math.min(18, 4 + amount) : 0;

    const arrivals = Array.from({ length: amount }, (_, index) => {
        const angle = (index / amount) * Math.PI * 2;
        const startX = sourceX + Math.cos(angle) * spread;
        const startY = sourceY + Math.sin(angle) * spread;
        const { delay, duration } = getCoinFlightTiming(index, amount, 28, 300);
        const coin = document.createElement("img");

        coin.className = "coin-flight";
        coin.src = "img/coin.png";
        coin.alt = "";
        coin.style.left = `${startX}px`;
        coin.style.top = `${startY}px`;
        document.body.append(coin);

        const animation = coin.animate(
            getCoinFlightKeyframes(startX, startY, targetX, targetY, .7, .45, .15),
            {
                duration,
                delay,
                easing: "linear",
                fill: "both"
            }
        );

        return animation.finished.then(() => {
            coin.remove();
            incrementDisplayedCoinCount();
            return true;
        }, () => {
            coin.remove();
            return false;
        });
    });

    return Promise.all(arrivals).then(results => results.every(Boolean));
}

function animateTaskChestOpening(chest) {
    const openChestSource = "img/menu_chest_open.png";
    if (typeof Element.prototype.animate !== "function") {
        chest.src = openChestSource;
        return Promise.resolve();
    }

    return new Promise(resolve => {
        const squashAnimation = chest.animate(
            [{ transform: "scaleY(1)" }, { transform: "scaleY(.62)" }],
            { duration: 130, easing: "ease-in", fill: "forwards" }
        );
        squashAnimation.onfinish = () => {
            if (!chest.isConnected) {
                resolve();
                return;
            }

            chest.src = openChestSource;
            const openingAnimation = chest.animate(
                [
                    { transform: "scaleY(.62)" },
                    { transform: "scaleY(1.12)", offset: .72 },
                    { transform: "scaleY(1)" }
                ],
                { duration: 250, easing: "cubic-bezier(.16, 1, .3, 1)" }
            );
            openingAnimation.onfinish = resolve;
            openingAnimation.oncancel = resolve;
            squashAnimation.oncancel = null;
            squashAnimation.cancel();
        };
        squashAnimation.oncancel = () => {
            if (chest.isConnected) chest.src = openChestSource;
            resolve();
        };
    });
}

function renderTasks(period, fadeIn = false) {
    if (!taskList) return;// Safe Guard for When on Other Pages

    const tasks = taskData[period];
    taskList.replaceChildren();

    tasks.forEach((task, index) => {
        const row = document.createElement("article");
        row.className = `task-row completeable${task.completed ? " completed" : ""}${task.priority ? " priority-task" : ""}`;
        if (fadeIn) {
            row.classList.add("task-row-fade-in");
            row.style.setProperty("--task-row-fade-delay", `${index * 85}ms`);
            window.requestAnimationFrame(() => {
                window.requestAnimationFrame(() => row.classList.add("is-visible"));
            });
        }

        console.log(task);
        console.log(task.coinReward);

        if (task.priority) {
            const priorityIcon = document.createElement("img");
            priorityIcon.className = "priority-icon";
            priorityIcon.src = "img/priority-task.png";
            priorityIcon.alt = "Priority";
            row.append(priorityIcon);
        }

        const icon = document.createElement("img");
        icon.className = "task-icon";
        const categoryName = task.categoryTag ?? task.CategoryTag ?? task.category ?? task.Category ?? "";
        const category = typeof categoryName === "string" ? categoryName.trim().toLowerCase() : "";
        icon.src = `/img/icons/${taskCategoryIcons[category] ?? taskCategoryIcons.sleep}`;
        icon.alt = categoryName ? `${categoryName} category` : "Task category unavailable";

        const title = document.createElement("span");
        title.className = "task-text";
        const titleContent = document.createElement("span");
        titleContent.className = "task-text-content";
        titleContent.textContent = task.title;
        title.append(titleContent);

        const reward = document.createElement("span");
        reward.className = "task-reward";
        const chestWrap = document.createElement("span");
        chestWrap.className = "chest-wrap";
        const chest = document.createElement("img");
        chest.className = "chest";
        chest.src = task.completed ? "img/menu_chest_open.png" : "img/menu_chest.png";
        chest.alt = "";
        chestWrap.append(chest);
        reward.append(chestWrap);

        if (!task.completed) {
            const coin = document.createElement("span");
            coin.className = "coin";
            const value = document.createElement("span");
            value.className = "reward-value";
            value.textContent = task.coinReward;
            reward.append(coin, value);
            if (task.priority) {
                const multiplier = document.createElement("span");
                multiplier.className = "priority-multiplier";
                multiplier.textContent = "x2";
                reward.append(multiplier);
            }
        }

        row.append(icon, title, reward);

        const complete = async () => {
            if (task.completed || task.completing) return;

            task.completing = true;
            try {
                if (!taskCompletionUrl || !taskRequestVerificationToken) {
                    throw new Error("Task completion requires its URL and verification token.");
                }

                const response = await fetch(taskCompletionUrl, {
                    method: "POST",
                    credentials: "same-origin",
                    headers: {
                        "Content-Type": "application/x-www-form-urlencoded"
                    },
                    body: new URLSearchParams({
                        "__RequestVerificationToken": taskRequestVerificationToken,
                        "userTaskId": task.userTaskId
                    })
                });
                if (!response.ok || response.redirected) {
                    const details = (await response.text()).trim();
                    throw new Error(details || `Completing the task failed with status ${response.status}.`);
                }

                const result = await response.json();
                task.completed = true;
                row.classList.add("completed");
                const chestAnimation = animateTaskChestOpening(chest);
                showExperienceReward(result.experienceAwarded);
                const playerLevel = document.querySelector(".player-level");
                const previousLevel = Number(playerLevel?.textContent.match(/\d+/)?.[0]);
                const leveledUp = Number.isInteger(result.level) &&
                    Number.isInteger(previousLevel) &&
                    result.level > previousLevel;
                const previousProgress = playerLevel
                    ? Number.parseFloat(getComputedStyle(playerLevel).getPropertyValue("--level-progress"))
                    : NaN;
                if (playerLevel && Number.isInteger(result.level)) {
                    playerLevel.dataset.level = String(result.level);
                    playerLevel.textContent = `LEVEL ${result.level}`;
                }
                let progress = NaN;
                if (Number.isInteger(result.level) && Number.isInteger(result.currentXP) &&
                    Number.isInteger(result.experienceForNextLevel)) {
                    const maxLevel = result.level >= 99;
                    const remaining = Math.max(0, result.experienceForNextLevel - result.currentXP);
                    progress = maxLevel
                        ? 100
                        : Math.min(100, Math.round(result.currentXP * 100 / Math.max(1, result.experienceForNextLevel)));
                    const experienceLabel = document.querySelector(".player-copy small");
                    const currentXPLabel = document.querySelector(".player-current-xp-value");
                    const requiredXPLabel = document.querySelector(".player-current-xp-required");
                    const experienceBar = document.querySelector(".xp-track-fill");
                    const experienceBarLevel = document.querySelector(".xp-track-level");
                    if (experienceLabel) {
                        experienceLabel.textContent = maxLevel ? "Max level reached" : `${remaining} EXP needed to level up`;
                    }
                    if (currentXPLabel) {
                        currentXPLabel.textContent = String(result.currentXP);
                    }
                    if (requiredXPLabel) {
                        requiredXPLabel.textContent = maxLevel ? "MAX" : String(result.experienceForNextLevel);
                    }
                    if (experienceBar) {
                        experienceBar.style.width = `${progress}%`;
                    }
                    if (experienceBarLevel) {
                        experienceBarLevel.textContent = `LEVEL ${result.level}`;
                    }
                    if (playerLevel) {
                        playerLevel.style.setProperty("--level-progress", `${progress}%`);
                    }
                }
                if (leveledUp) {
                    shinePlayerAvatar();
                    document.body.classList.add("level-up-pending");
                    try {
                        await waitForLevelProgressAnimation(playerLevel, previousProgress, progress);
                        await showLevelRewardAfterSound(result.level, result.levelRewards);
                    } finally {
                        document.body.classList.remove("level-up-pending");
                    }
                }
                const coinChange = beginCoinChangeAnimation(result.coins);
                const coinAnimation = animateCoinReward(row, result.reward);
                await updateDisplayedCoinBalance(result.coins, coinAnimation, coinChange);
                await chestAnimation;
                renderTasks(period);
            } catch (error) {
                task.completing = false;
                console.error("Could not complete the task.", error);
            }
        };
        row.addEventListener("click", complete);

        if (index === tasks.length - 1) row.classList.add("last-task");
        taskList.append(row);
        window.requestAnimationFrame(() => updateTaskTitleOverflow(title));
    });
}

window.addEventListener("resize", () => {
    taskList?.querySelectorAll(".task-text").forEach(updateTaskTitleOverflow);
});

document.addEventListener("click", event => {
    if (!document.body.classList.contains("level-up-pending")) return;

    const target = event.target instanceof Element ? event.target : null;
    if (!target?.closest("a[href], .tab")) return;

    event.preventDefault();
    event.stopImmediatePropagation();
}, true);

document.addEventListener("submit", event => {
    if (!document.body.classList.contains("level-up-pending")) return;

    event.preventDefault();
    event.stopImmediatePropagation();
}, true);

function selectPeriod(tab) {
    if (!tab || document.body.classList.contains("level-up-pending") || tab.classList.contains("active")) return;

    const period = tab.dataset.period;
    const updateTabs = () => {
        document.querySelectorAll(".tab").forEach(item => {
            const selected = item === tab;
            item.classList.toggle("active", selected);
        });
        positionTabCarousel(period);
    };

    updateTabs();
    renderTasks(period);
    taskScroll.scrollTop = 0;
}

function setProfileOpen(open) {
    playElementsTransitionSound(open ? "in" : "out");
    playerCard.classList.toggle("profile-open", open);
    playerCard.classList.toggle("profile-collapsed", !open);
}

function setAquariumOpen(open) {
    if (open && !gameShell.classList.contains("elements-open")) {
        window.triggerHapticFeedback("menu");
    }
    playElementsTransitionSound(open ? "in" : "out");
    if (open) {
        aquariumTank.style.setProperty("--water-level", "0%");
        void aquariumTank.offsetWidth;
    }
    gameShell.classList.toggle("elements-open", open);
    if (open) {
        window.requestAnimationFrame(() => {
            window.requestAnimationFrame(() => {
                if (gameShell.classList.contains("elements-open")) {
                    aquariumTank.style.setProperty("--water-level", `${aquariumStatus.dataset.percent}%`);
                }
            });
        });
    } else {
        aquariumTank.style.setProperty("--water-level", "0%");
    }
    elementsToggle.querySelector("b").textContent = open ? "‹" : "›";
}

if (playerCard && profileToggle) {
    profileToggle.addEventListener("click", () => {
        setProfileOpen(!playerCard.classList.contains("profile-open"));
    });
}

if (gameShell) {
    const selectedPresentation = localStorage.getItem(graphicalPresentationKey) === "advanced"
        ? "advanced"
        : "default";
    graphicalPresentationOptions.forEach(option => {
        option.checked = option.value === selectedPresentation;
    });
    document.documentElement.classList.toggle("graphical-advanced", selectedPresentation === "advanced");
    const mobileLetterboxedEnabled = localStorage.getItem(mobileLetterboxedKey) === "true";
    mobileLetterboxedOptions.forEach(option => {
        option.checked = (option.value === "on") === mobileLetterboxedEnabled;
    });

    let activeInfoPanel = null;
    let optionsTransitionTimeout;
    function setInfoPanel(panel) {
        window.clearTimeout(optionsTransitionTimeout);
        const previousPanel = activeInfoPanel;
        if (previousPanel !== panel) {
            if (panel === "credits") {
                playCreditsHorseSound();
            } else {
                playAquariumMenuSound(Boolean(panel));
            }
        }
        activeInfoPanel = panel;

        if (panel) {
            const selectedPanel = panel === "options" ? optionsPanel : creditsPanel;
            const otherPanel = panel === "options" ? creditsPanel : optionsPanel;
            otherPanel.inert = true;
            selectedPanel.hidden = false;
            selectedPanel.inert = false;
            taskPanel.inert = true;
            window.requestAnimationFrame(() => {
                if (activeInfoPanel === panel) {
                    gameShell.classList.toggle("options-open", panel === "options");
                    gameShell.classList.toggle("credits-open", panel === "credits");
                    if (panel === "options") {
                        optionsCloseButton.focus();
                    } else {
                        creditsCloseButton.focus();
                    }
                }
            });
            if (previousPanel && previousPanel !== panel) {
                optionsTransitionTimeout = window.setTimeout(() => {
                    const previousElement = previousPanel === "options" ? optionsPanel : creditsPanel;
                    if (activeInfoPanel !== previousPanel) previousElement.hidden = true;
                }, 340);
            }
            return;
        }

        gameShell.classList.remove("options-open");
        gameShell.classList.remove("credits-open");
        optionsPanel.inert = true;
        creditsPanel.inert = true;
        taskPanel.inert = false;
        optionsTransitionTimeout = window.setTimeout(() => {
            if (!activeInfoPanel) {
                optionsPanel.hidden = true;
                creditsPanel.hidden = true;
            }
        }, 340);
        (previousPanel === "credits" ? creditsButton : settingsButton).focus();
    }

    settingsButton.addEventListener("click", () => setInfoPanel(activeInfoPanel === "options" ? null : "options"));
    creditsButton.addEventListener("click", () => setInfoPanel(activeInfoPanel === "credits" ? null : "credits"));
    optionsCloseButton.addEventListener("click", () => setInfoPanel(null));
    creditsCloseButton.addEventListener("click", () => setInfoPanel(null));
    musicCreditAudios.forEach(audio => registerAudioPlayer(audio, "music"));
    musicCreditsDialog.querySelectorAll(".music-credit-track").forEach(track => {
        const audio = track.querySelector(".music-credit-audio");
        const button = track.querySelector(".music-credit-play");
        const playIcon = button.querySelector(".music-credit-play-icon");
        const playLabel = button.querySelector(".music-credit-play-label");
        const progress = track.querySelector(".music-credit-progress > span");
        const status = track.querySelector(".music-credit-preview-status");
        const title = track.querySelector(".music-credit-track-info strong").textContent;

        const updateButton = () => {
            const isPlaying = !audio.paused;
            button.setAttribute("aria-pressed", String(isPlaying));
            playIcon.textContent = isPlaying ? "Ⅱ" : "▶";
            playLabel.textContent = isPlaying ? "Pause preview" : "30s preview";
        };

        audio.addEventListener("play", updateButton);
        audio.addEventListener("pause", updateButton);
        audio.addEventListener("ended", () => {
            audio.currentTime = 0;
            progress.style.width = "0%";
        });
        audio.addEventListener("timeupdate", () => {
            progress.style.width = `${Math.min(audio.currentTime / 30, 1) * 100}%`;
            if (audio.currentTime >= 30) {
                audio.pause();
                audio.currentTime = 0;
                progress.style.width = "0%";
            }
        });
        audio.addEventListener("error", () => {
            status.textContent = "Preview unavailable.";
            console.error(`Unable to load music preview "${title}".`, audio.error);
        });
        button.addEventListener("click", () => {
            status.textContent = "";
            if (!audio.paused) {
                audio.pause();
                return;
            }

            musicCreditAudios.forEach(otherAudio => {
                if (otherAudio !== audio) otherAudio.pause();
            });
            audio.play().catch(error => {
                status.textContent = "Preview unavailable.";
                console.error(`Unable to play music preview "${title}".`, error);
            });
        });
    });
    let musicPlayersToResume = [];
    musicCreditsButton.addEventListener("click", () => {
        musicPlayersToResume = [taskMenuMusicPlayer, aquariumListMusicPlayer]
            .filter(player => player && !player.paused);
        musicPlayersToResume.forEach(player => player.pause());
        musicCreditsDialog.showModal();
    });
    musicCreditsCloseButton.addEventListener("click", () => musicCreditsDialog.close());
    musicCreditsDialog.addEventListener("keydown", event => {
        if (event.key === "Escape") event.stopPropagation();
    });
    musicCreditsDialog.addEventListener("click", event => {
        if (event.target === musicCreditsDialog) musicCreditsDialog.close();
    });
    musicCreditsDialog.addEventListener("close", () => {
        musicCreditAudios.forEach(audio => {
            audio.pause();
            if (audio.readyState > 0) audio.currentTime = 0;
            audio.closest(".music-credit-track").querySelector(".music-credit-progress > span").style.width = "0%";
        });
        musicPlayersToResume.forEach(player => {
            player.play().catch(error => {
                console.error("Unable to resume task menu music after closing music credits.", error);
            });
        });
        musicPlayersToResume = [];
    });
    optionsPanel.querySelectorAll("details").forEach(details => {
        details.addEventListener("toggle", () => playAquariumMenuSound(details.open));
    });
    graphicalPresentationOptions.forEach(option => {
        option.addEventListener("change", () => {
            if (option.checked) playSideNavigationSound("right");
        });
    });
    mobileLetterboxedOptions.forEach(option => {
        option.addEventListener("change", () => {
            if (!option.checked) return;

            const enabled = option.value === "on";
            localStorage.setItem(mobileLetterboxedKey, String(enabled));
            syncMobileLetterboxing();
            playSideNavigationSound("right");
        });
    });
    optionsPanel.querySelector("form")?.addEventListener("submit", () => {
        playElementsTransitionSound("out");
    });
    const deleteUserDataForm = document.querySelector("#deleteUserDataForm");
    const deleteUserDataStatus = document.querySelector("#deleteUserDataStatus");
    const deleteUserDataSubmit = deleteUserDataForm?.querySelector('button[type="submit"]');

    deleteUserDataForm?.addEventListener("submit", async event => {
        if (!window.confirm("This permanently deletes your account and all its saved data. This cannot be undone. Continue?")) {
            event.preventDefault();
            return;
        }

        event.preventDefault();
        if (!deleteUserDataForm.reportValidity()) return;
        if (!deleteUserDataStatus || !deleteUserDataSubmit) {
            throw new Error("Account deletion requires its status message and submit button.");
        }

        deleteUserDataStatus.hidden = true;
        deleteUserDataStatus.textContent = "";
        deleteUserDataSubmit.disabled = true;
        try {
            const response = await fetch(deleteUserDataForm.action, {
                method: deleteUserDataForm.method.toUpperCase(),
                headers: {
                    "Accept": "application/json",
                    "X-Requested-With": "XMLHttpRequest"
                },
                body: new FormData(deleteUserDataForm),
                credentials: "same-origin"
            });
            const responseText = await response.text();
            let result;
            try {
                result = JSON.parse(responseText);
            } catch {
                throw new Error("Could not delete your account. Please try again.");
            }
            if (!response.ok || result.success !== true || typeof result.redirectUrl !== "string") {
                throw new Error(result.message || "Could not delete your account.");
            }

            try {
                await playAccountExitTransition("Thank you for riding the tide with us", result.redirectUrl);
            } catch (error) {
                console.error("Could not run the account deletion transition.", error);
                window.location.assign(result.redirectUrl);
            }
        } catch (error) {
            console.error("Could not delete the account.", error);
            deleteUserDataStatus.textContent = error instanceof Error
                ? error.message
                : "Could not delete your account. Please try again.";
            deleteUserDataStatus.hidden = false;
            deleteUserDataSubmit.disabled = false;
        }
    });
    document.querySelector("#clearUserDataForm")?.addEventListener("submit", event => {
        if (!window.confirm("This permanently clears your aquariums, quiz results, tasks, journals, coins, and progress. Your account will remain, and you will start over. Continue?")) {
            event.preventDefault();
        }
    });
    if (document.body.dataset.accountSettingsMessage === "true") {
        setInfoPanel("options");
    }
    window.addEventListener("keydown", event => {
        if (event.key === "Escape" && activeInfoPanel) {
            setInfoPanel(null);
        }
    });
    graphicalPresentationOptions.forEach(option => {
        option.addEventListener("change", () => {
            if (!option.checked) return;

            localStorage.setItem(graphicalPresentationKey, option.value);
            document.documentElement.classList.toggle("graphical-advanced", option.value === "advanced");
        });
    });
    tabsContainer.addEventListener("click", event => {
        if (document.body.classList.contains("level-up-pending")) {
            event.preventDefault();
            return;
        }

        const tabs = [...tabsContainer.querySelectorAll(".tab")];
        const target = event.target instanceof Element ? event.target.closest(".tab") : null;
        let clickedTab = target;

        if (event.detail > 0 && Number.isFinite(event.clientX)) {
            clickedTab = tabs.reduce((nearest, tab) => {
                const rect = tab.getBoundingClientRect();
                const distance = Math.abs(event.clientX - (rect.left + rect.width / 2));
                if (!nearest || distance < nearest.distance) return { tab, distance };
                return nearest;
            }, null)?.tab || target;
        }

        if (clickedTab && !clickedTab.classList.contains("active")) {
            playSideNavigationSound(clickedTab.dataset.position);
        }
        selectPeriod(clickedTab);
    });

    function positionTabCarousel(selectedPeriod) {
        const periods = ["monthly", "daily", "weekly"];
        const selectedIndex = periods.indexOf(selectedPeriod);
        if (selectedIndex === -1) {
            throw new RangeError(`Unknown task period: ${selectedPeriod}`);
        }

        document.querySelectorAll(".tab").forEach(tab => {
            const offset = (periods.indexOf(tab.dataset.period) - selectedIndex + periods.length) % periods.length;
            tab.dataset.position = offset === 0 ? "center" : offset === 1 ? "right" : "left";
        });
    }

    elementsToggle.addEventListener("click", () => {
        setAquariumOpen(!gameShell.classList.contains("elements-open"));
    });
    aquariumBackdrop.addEventListener("click", () => setAquariumOpen(false));

    if (aquariumListButton && aquariumSelector) {
        const aquariumSelectorStage = document.querySelector("#aquariumSelectorStage");
        const aquariumSelectorNumbers = document.querySelector("#aquariumSelectorNumbers");
        const aquariumSelectorTitleCreate = document.querySelector("#aquariumSelectorTitleCreate");
        const aquariumSelectorTitleNumber = document.querySelector("#aquariumSelectorTitleNumber");
        const aquariumSelectorHint = document.querySelector("#aquariumSelectorHint");
        const aquariumSelectorClose = document.querySelector("#aquariumSelectorClose");
        const aquariumUnlockPopup = document.querySelector("#aquariumUnlockPopup");
        const aquariumUnlockMessage = document.querySelector("#aquariumUnlockMessage");
        const aquariumUnlockClose = document.querySelector("#aquariumUnlockClose");
        const aquariumLink = document.querySelector(".aquarium-tab a");
        let aquariumEntries = [];
        const aquariumPreviewCache = new Map();
        const aquariumPreviewRequests = new Map();
        const aquariumPreviewFishByCard = new WeakMap();
        const aquariumActivePreviewFish = new Set();
        let aquariumPreviewAnimationFrame = 0;
        let aquariumPreviewLastFrameTime = null;
        let aquariumScrollSyncFrame = 0;
        let aquariumSelectorIntroTimeout = 0;
        let createdAquariumCount = 1;
        let aquariumChoiceInProgress = false;
        let selectedAquariumNumber = Number(localStorage.getItem(selectedAquariumStorageKey));
        if (!isValidAquariumNumber(selectedAquariumNumber)) {
            selectedAquariumNumber = 1;
            localStorage.setItem(selectedAquariumStorageKey, String(selectedAquariumNumber));
        }
        const aquariumPreviewObserver = typeof window.IntersectionObserver === "function"
            ? new window.IntersectionObserver(observedPreviews => {
                observedPreviews.forEach(observedPreview => {
                    observedPreview.target.classList.toggle("is-preview-visible", observedPreview.isIntersecting);
                    setAquariumPreviewAnimations(
                        observedPreview.target,
                        observedPreview.isIntersecting
                    );
                    if (!observedPreview.isIntersecting) return;
                    const preview = observedPreview.target;
                    const aquariumId = Number(preview.dataset.aquariumId);
                    const entry = aquariumEntries.find(aquarium => aquarium.aquariumId === aquariumId);
                    if (entry) void loadAquariumPreview(entry, preview);
                });
            }, { root: aquariumSelectorStage, rootMargin: "180px" })
            : null;
        let canCreateNextAquarium = false;

        async function loadAquariumEntries() {
            const response = await fetch("/Aquarium/GetAquariums");
            if (!response.ok) {
                throw new Error(`Unable to load aquariums (${response.status}).`);
            }

            const entries = await response.json();
            if (!Array.isArray(entries) || entries.length === 0) {
                throw new Error("No aquariums are available.");
            }

            aquariumEntries = entries;
            createdAquariumCount = entries.length;
            const newestAquarium = entries[entries.length - 1];
            canCreateNextAquarium = newestAquarium.canCreateNextAquarium
                ?? Number(newestAquarium.completionPercentage) >= 100;
            selectedAquariumNumber = Number(localStorage.getItem(selectedAquariumStorageKey));
            if (!isValidAquariumNumber(selectedAquariumNumber)) selectedAquariumNumber = 1;
            selectedAquariumNumber = new URLSearchParams(window.location.search).get("startNewAquarium") === "true"
                ? createdAquariumCount + 1
                : Math.min(selectedAquariumNumber, createdAquariumCount + 1);
        }

        function updateAquariumStatusProgress() {
            const selectedAquarium = aquariumEntries[selectedAquariumNumber - 1];
            setAquariumPercent(selectedAquarium?.completionPercentage ?? 0);
        }

        function createAquariumPreviewSandLayer(className, pathData) {
            const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
            const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
            svg.classList.add("aquarium-preview-sand", className);
            svg.setAttribute("viewBox", "0 0 1 1");
            svg.setAttribute("preserveAspectRatio", "none");
            path.setAttribute("d", pathData);
            path.setAttribute("fill", "currentColor");
            svg.appendChild(path);
            return svg;
        }

        function getAquariumPreviewGridMetrics(tank) {
            const width = tank.clientWidth;
            const height = tank.clientHeight;
            if (width <= 0 || height <= 0) return null;

            const visualRows = Math.max(4, Math.round(height / (width / 28)));
            const cellSize = Math.min(width / 28, height / visualRows);
            const rowScale = visualRows / 16;

            return {
                cellSize,
                rowScale,
                offsetX: (width - cellSize * 28) / 2,
                offsetY: (height - cellSize * visualRows) / 2
            };
        }

        function setAquariumPreviewAnimations(preview, isVisible) {
            const fish = aquariumPreviewFishByCard.get(preview) || [];
            const aquariumNumber = Number(preview.dataset.aquariumNumber);
            const isSelectedOrAdjacent = Math.abs(aquariumNumber - selectedAquariumNumber) <= 1;
            if (!isVisible || !isSelectedOrAdjacent || aquariumSelector.hidden) {
                fish.forEach(previewFish => aquariumActivePreviewFish.delete(previewFish));
                return;
            }

            fish.forEach(previewFish => {
                aquariumActivePreviewFish.add(previewFish);
            });
            startAquariumPreviewAnimation();
        }

        function syncAquariumPreviewAnimationRange() {
            aquariumSelectorStage.querySelectorAll(".aquarium-selector-preview").forEach(preview => {
                setAquariumPreviewAnimations(
                    preview,
                    preview.classList.contains("is-preview-visible")
                );
            });
        }

        function stopAquariumPreviewAnimations(preview) {
            const fish = aquariumPreviewFishByCard.get(preview) || [];
            fish.forEach(previewFish => aquariumActivePreviewFish.delete(previewFish));
            aquariumPreviewFishByCard.delete(preview);
        }

        function startAquariumPreviewAnimation() {
            if (aquariumPreviewAnimationFrame || aquariumActivePreviewFish.size === 0) return;
            aquariumPreviewLastFrameTime = null;
            aquariumPreviewAnimationFrame = window.requestAnimationFrame(animateAquariumPreviewFish);
        }

        function createAquariumPreviewFish(image, x, y, width, height, speed, tank) {
            const bounds = {
                maxX: Math.max(0, tank.clientWidth - width),
                maxY: Math.max(
                    0,
                    Math.min(
                        tank.clientHeight - height,
                        tank.clientHeight * 0.726 + 100 * tank.clientWidth / Math.max(1, window.innerWidth) - height
                    )
                )
            };
            const fish = {
                element: image,
                tank,
                x: Math.max(0, Math.min(x, bounds.maxX)),
                y: Math.max(0, Math.min(y, bounds.maxY)),
                targetX: Math.random() * bounds.maxX,
                targetY: Math.random() * bounds.maxY,
                width,
                height,
                speed,
                rotation: null,
                moving: false,
                pauseUntil: performance.now() + 200 + Math.random() * 800
            };
            image.style.left = `${fish.x}px`;
            image.style.top = `${fish.y}px`;
            return fish;
        }

        function animateAquariumPreviewFish(now) {
            const elapsedSeconds = Math.min(
                (now - (aquariumPreviewLastFrameTime ?? now)) / 1000,
                0.05
            );
            aquariumPreviewLastFrameTime = now;

            aquariumActivePreviewFish.forEach(fish => {
                if (!fish.element.isConnected) {
                    aquariumActivePreviewFish.delete(fish);
                    return;
                }

                const maxX = Math.max(0, fish.tank.clientWidth - fish.width);
                const sandTop = fish.tank.clientHeight * 0.726
                    + 100 * fish.tank.clientWidth / Math.max(1, window.innerWidth);
                const maxY = Math.max(0, Math.min(fish.tank.clientHeight - fish.height, sandTop - fish.height));
                fish.x = Math.max(0, Math.min(fish.x, maxX));
                fish.y = Math.max(0, Math.min(fish.y, maxY));
                fish.targetX = Math.max(0, Math.min(fish.targetX, maxX));
                fish.targetY = Math.max(0, Math.min(fish.targetY, maxY));

                if (!fish.moving) {
                    if (now < fish.pauseUntil) return;
                    fish.moving = true;
                    fish.targetX = Math.random() * maxX;
                    fish.targetY = Math.random() * maxY;
                }

                const dx = fish.targetX - fish.x;
                const dy = fish.targetY - fish.y;
                const distance = Math.hypot(dx, dy);
                if (distance < 3) {
                    fish.moving = false;
                    fish.pauseUntil = now + 700 + Math.random() * 800;
                    return;
                }

                const step = Math.min(distance, fish.speed * elapsedSeconds);
                const movementX = dx / distance * fish.speed;
                const movementY = dy / distance * fish.speed;
                fish.x = Math.max(0, Math.min(maxX, fish.x + dx / distance * step));
                fish.y = Math.max(0, Math.min(maxY, fish.y + dy / distance * step));
                fish.element.style.left = `${fish.x}px`;
                fish.element.style.top = `${fish.y}px`;

                const direction = Math.atan2(movementY, movementX) * (180 / Math.PI);
                const targetRotation = movementX > 0 ? direction : direction - 180;
                if (fish.rotation === null) {
                    fish.rotation = targetRotation;
                } else {
                    const rotationDelta = ((targetRotation - fish.rotation + 540) % 360) - 180;
                    fish.rotation += rotationDelta * (1 - Math.exp(-1.5 * elapsedSeconds));
                }
                const flip = movementX > 0 ? -1 : 1;
                fish.element.style.transform = `rotate(${fish.rotation}deg) scaleX(${flip})`;
            });

            if (aquariumActivePreviewFish.size > 0) {
                aquariumPreviewAnimationFrame = window.requestAnimationFrame(animateAquariumPreviewFish);
            } else {
                aquariumPreviewAnimationFrame = 0;
                aquariumPreviewLastFrameTime = null;
            }
        }

        function setPreviewStatus(preview, message) {
            const status = preview.querySelector(".aquarium-preview-state");
            if (status) status.textContent = message;
        }

        function addAquariumPreviewContents(preview, contents) {
            const lifeLayer = preview.querySelector(".aquarium-preview-life");
            const tank = preview.querySelector(".aquarium-preview-tank");
            const loadingState = preview.querySelector(".aquarium-preview-state");
            if (!lifeLayer || !tank || !loadingState) return;

            lifeLayer.querySelectorAll(".aquarium-preview-object, .aquarium-preview-fish").forEach(image => image.remove());
            const gridMetrics = getAquariumPreviewGridMetrics(tank);
            if (!gridMetrics) {
                throw new Error("Cannot render an aquarium preview without tank dimensions.");
            }

            contents.objects.forEach(object => {
                if (!object.sprite) return;
                const [gridWidthText, gridHeightText] = String(object.gridSpace || "").toLowerCase().split("x");
                const gridWidth = Number(gridWidthText);
                const gridHeight = Number(gridHeightText);
                const sandLayer = Number(object.sandLayer);
                const gridX = Number(object.gridX);
                const gridY = Number(object.gridY);
                if (!Number.isInteger(gridWidth) || !Number.isInteger(gridHeight)
                    || gridWidth < 1 || gridWidth > 28 || gridHeight < 1 || gridHeight > 4
                    || !Number.isInteger(sandLayer) || sandLayer < 0 || sandLayer > 5
                    || !Number.isInteger(gridX) || gridX < 0 || gridX + gridWidth > 28
                    || !Number.isInteger(gridY) || gridY < 0 || gridY + gridHeight > 4) {
                    console.error("Could not display a placed aquarium object with invalid grid data.", object);
                    return;
                }

                const image = document.createElement("img");
                const footprintWidth = gridWidth * gridMetrics.cellSize;
                const footprintHeight = gridHeight * gridMetrics.rowScale * gridMetrics.cellSize;
                const objectName = String(object.name || "");
                const objectScale = /\banchor\b/i.test(objectName)
                    ? 2
                    : /sand[\s-]*castle/i.test(objectName) ? 2.8 : 3.3;
                const rowOffset = sandLayer >= 3 ? 0 : 12;
                image.className = "aquarium-preview-object";
                image.dataset.sandLayer = String(sandLayer);
                image.src = object.sprite;
                image.alt = "";
                image.draggable = false;
                image.style.left = `${gridMetrics.offsetX + gridX * gridMetrics.cellSize}px`;
                image.style.top = `${gridMetrics.offsetY + (rowOffset + gridY) * gridMetrics.rowScale * gridMetrics.cellSize}px`;
                image.style.width = `${footprintWidth}px`;
                image.style.height = `${footprintHeight}px`;
                image.style.zIndex = String([8, 9, 10, 11, 12, 13][sandLayer]);
                image.style.transform = sandLayer < 3 && /sand[\s-]*castle/i.test(objectName)
                    ? `translateY(-${tank.clientHeight * 0.090741}px) scale(${objectScale})`
                    : `scale(${objectScale})`;
                lifeLayer.appendChild(image);
            });

            const previewFish = [];
            const smallFishSpecies = new Set(["Australian Prowfish", "Jewelfish", "Beardfish", "Boxfish"]);
            const largeFishSpecies = new Set(["Pelican Eel", "Paddlefish", "Butterfly Ray", "Yellowtail Amberjack", "Gombessa"]);
            contents.fish.forEach(fish => {
                if (!fish.sprite) return;
                const image = document.createElement("img");
                let speedMin = 40;
                let speedMax = 70;
                const baseWidth = fish.species === "Clownfish"
                    ? 120
                    : smallFishSpecies.has(fish.species)
                        ? 150
                        : largeFishSpecies.has(fish.species) ? 300 : 250;
                if (fish.species === "Clownfish") {
                    speedMin = 150;
                    speedMax = 200;
                } else if (smallFishSpecies.has(fish.species)) {
                    speedMin = 70;
                    speedMax = 100;
                } else if (largeFishSpecies.has(fish.species)) {
                    speedMin = 20;
                    speedMax = 40;
                }
                const fishWidth = Math.max(22, Math.min(tank.clientWidth * 0.3, baseWidth * tank.clientWidth / 1920));
                const fishAspectRatio = Number(fish.height) / Number(fish.width);
                const fishHeight = fishWidth * (
                    Number.isFinite(fishAspectRatio) && fishAspectRatio > 0
                        ? Math.min(fishAspectRatio, 2.4)
                        : 0.7
                );
                const maxX = Math.max(0, tank.clientWidth - fishWidth);
                const maxY = Math.max(0, tank.clientHeight * 0.72 - fishHeight);
                const sourceX = Number(fish.xCord);
                const sourceY = Number(fish.yCord);
                const left = Number.isFinite(sourceX)
                    ? Math.max(0, Math.min(maxX, sourceX / Math.max(1, window.innerWidth) * tank.clientWidth))
                    : maxX / 2;
                const top = Number.isFinite(sourceY)
                    ? Math.max(0, Math.min(maxY, sourceY / Math.max(1, window.innerHeight) * tank.clientHeight))
                    : maxY / 2;
                image.className = "aquarium-preview-fish";
                image.src = fish.sprite;
                image.alt = "";
                image.draggable = false;
                image.style.left = `${left}px`;
                image.style.top = `${top}px`;
                image.style.width = `${fishWidth}px`;
                lifeLayer.appendChild(image);
                const speed = (speedMin + Math.random() * (speedMax - speedMin))
                    * tank.clientWidth / Math.max(1, window.innerWidth);
                previewFish.push(createAquariumPreviewFish(
                    image,
                    left,
                    top,
                    fishWidth,
                    fishHeight,
                    speed,
                    tank
                ));
            });

            aquariumPreviewFishByCard.set(preview, previewFish);
            setAquariumPreviewAnimations(preview, preview.classList.contains("is-preview-visible"));
            loadingState.hidden = true;
            preview.dataset.previewState = "loaded";
        }

        async function loadAquariumPreview(aquarium, preview) {
            if (preview.dataset.previewState === "loading" || preview.dataset.previewState === "loaded") return;
            preview.dataset.previewState = "loading";
            setPreviewStatus(preview, "Checking the water...");

            try {
                let request = aquariumPreviewRequests.get(aquarium.aquariumId);
                if (!request) {
                    request = Promise.all([
                        fetch(`/Aquarium/GetAllAquariumFish?aquariumId=${aquarium.aquariumId}`),
                        fetch(`/Aquarium/GetAquariumObjects?aquariumId=${aquarium.aquariumId}`)
                    ]).then(async ([fishResponse, objectResponse]) => {
                        if (!fishResponse.ok) {
                            throw new Error(`Could not load aquarium fish (${fishResponse.status}).`);
                        }
                        if (!objectResponse.ok) {
                            throw new Error(`Could not load aquarium objects (${objectResponse.status}).`);
                        }
                        const [fish, objects] = await Promise.all([
                            fishResponse.json(),
                            objectResponse.json()
                        ]);
                        return { fish, objects };
                    });
                    aquariumPreviewRequests.set(aquarium.aquariumId, request);
                }

                const contents = aquariumPreviewCache.get(aquarium.aquariumId) || await request;
                aquariumPreviewCache.set(aquarium.aquariumId, contents);
                if (preview.isConnected) addAquariumPreviewContents(preview, contents);
            } catch (error) {
                preview.dataset.previewState = "error";
                setPreviewStatus(preview, "Preview unavailable");
                console.error(`Could not load Aquarium ${aquarium.aquariumNumber} preview.`, error);
            } finally {
                aquariumPreviewRequests.delete(aquarium.aquariumId);
            }
        }

        function layoutAquariumSelectorNumbers() {
            const count = aquariumSelectorNumbers.children.length;
            const width = aquariumSelectorNumbers.clientWidth;
            const height = aquariumSelectorNumbers.clientHeight - 8;
            if (!count || width <= 0 || height <= 0) return;

            const gap = Math.min(10, Math.max(4, Math.round(width * 0.035)));
            const minimumColumns = count > 1 && width >= 64 ? 2 : 1;
            let bestColumns = minimumColumns;
            let bestSize = 0;
            for (let columns = minimumColumns; columns <= count; columns++) {
                const rows = Math.ceil(count / columns);
                const widthSize = (width - gap * (columns - 1)) / (columns * 1.12);
                const heightSize = (height - gap * (rows - 1)) / (rows * 1.12);
                const size = Math.min(68, widthSize, heightSize);
                if (size > bestSize || (size === bestSize && columns > bestColumns)) {
                    bestColumns = columns;
                    bestSize = size;
                }
            }

            const iconSize = Math.max(1, Math.floor(bestSize));
            aquariumSelectorNumbers.style.setProperty("--aquarium-selector-columns", String(bestColumns));
            aquariumSelectorNumbers.style.setProperty("--aquarium-selector-icon-size", `${iconSize}px`);
            aquariumSelectorNumbers.style.setProperty("--aquarium-selector-icon-gap", `${gap}px`);
            aquariumSelectorNumbers.style.setProperty(
                "--aquarium-selector-number-font-size",
                `${Math.max(9, Math.min(16, iconSize * 0.32))}px`
            );
        }

        window.addEventListener("resize", layoutAquariumSelectorNumbers);

        function renderAquariumSelector() {
            aquariumPreviewObserver?.disconnect();
            aquariumSelectorStage.querySelectorAll(".aquarium-selector-preview").forEach(stopAquariumPreviewAnimations);
            aquariumSelectorStage.replaceChildren();
            aquariumSelectorNumbers.replaceChildren();

            const selectorNumberButtonColors = {
                2: "#17472e",
                5: "#38204a"
            };

            for (let aquariumNumber = 1; aquariumNumber <= createdAquariumCount + 1; aquariumNumber++) {
                const entry = aquariumEntries[aquariumNumber - 1];
                const isCreatePlaceholder = !entry && aquariumNumber === createdAquariumCount + 1;
                const preview = document.createElement("button");
                const tank = document.createElement("span");
                const backgroundLayer = document.createElement("span");
                const lifeLayer = document.createElement("span");
                const waterline = document.createElement("span");
                const previewState = document.createElement("span");
                const shelf = document.createElement("span");
                const details = document.createElement("span");
                const aquariumLabel = document.createElement("span");
                const completion = document.createElement("span");
                const numberButton = document.createElement("button");

                preview.type = "button";
                preview.className = "aquarium-selector-preview";
                preview.dataset.aquariumNumber = String(aquariumNumber);
                preview.classList.toggle("is-create-placeholder", isCreatePlaceholder);
                if (entry) {
                    preview.dataset.aquariumId = String(entry.aquariumId);
                    preview.dataset.previewState = "idle";
                }

                tank.className = "aquarium-preview-tank";
                backgroundLayer.className = "aquarium-preview-background";
                lifeLayer.className = "aquarium-preview-life";
                const sandBack = createAquariumPreviewSandLayer(
                    "aquarium-preview-sand-back",
                    "M0 .18 C.05 .18 .06 .13 .12 .13 C.18 .13 .17 .22 .23 .22 C.29 .22 .31 .15 .37 .15 C.44 .15 .44 .23 .5 .23 C.56 .23 .57 .14 .63 .14 C.69 .14 .69 .21 .75 .21 C.81 .21 .82 .15 .88 .15 C.94 .15 .95 .18 1 .18 L1 1 L0 1 Z"
                );
                const sandMiddle = createAquariumPreviewSandLayer(
                    "aquarium-preview-sand-middle",
                    "M0 .18 C.06 .18 .07 .13 .13 .13 C.19 .13 .19 .23 .25 .23 C.31 .23 .32 .12 .38 .12 C.44 .12 .44 .21 .5 .21 C.56 .21 .58 .15 .64 .15 C.7 .15 .7 .24 .76 .24 C.82 .24 .83 .13 .89 .13 C.95 .13 .95 .18 1 .18 L1 1 L0 1 Z"
                );
                const sandFront = createAquariumPreviewSandLayer(
                    "aquarium-preview-sand-front",
                    "M0 .18 C.05 .18 .07 .13 .13 .13 C.19 .13 .18 .23 .24 .23 C.3 .23 .32 .15 .38 .15 C.44 .15 .44 .24 .5 .24 C.56 .24 .57 .12 .63 .12 C.69 .12 .7 .22 .76 .22 C.82 .22 .83 .14 .89 .14 C.95 .14 .95 .18 1 .18 L1 1 L0 1 Z"
                );
                if (!isCreatePlaceholder) lifeLayer.append(sandBack, sandMiddle, sandFront);
                waterline.className = "aquarium-preview-waterline";
                previewState.className = "aquarium-preview-state";
                previewState.textContent = isCreatePlaceholder ? "+" : "Checking the water...";
                shelf.className = "aquarium-shelf-board";
                details.className = "aquarium-preview-details";
                aquariumLabel.className = "aquarium-preview-label";
                const aquariumLabelPrefix = document.createElement("span");
                aquariumLabelPrefix.className = "aquarium-preview-label-prefix";
                aquariumLabelPrefix.textContent = "Aquarium";
                const aquariumLabelNumber = document.createElement("span");
                aquariumLabelNumber.className = "aquarium-preview-label-number";
                aquariumLabelNumber.textContent = String(aquariumNumber);
                aquariumLabel.append(aquariumLabelPrefix, " ", aquariumLabelNumber);
                completion.className = "aquarium-preview-completion";
                const previousAquariumCompletion = Number(
                    aquariumEntries[createdAquariumCount - 1]?.completionPercentage ?? 0
                );
                const progressToUnlock = Math.max(0, 100 - previousAquariumCompletion);
                if (entry) {
                    const percentage = document.createElement("span");
                    percentage.className = "aquarium-preview-completion-percent";
                    percentage.textContent = `${entry.completionPercentage}%`;
                    completion.append(percentage, " complete");
                } else if (canCreateNextAquarium) {
                    completion.textContent = "Ready to create";
                } else {
                    const percentage = document.createElement("span");
                    percentage.className = "aquarium-preview-completion-percent";
                    percentage.textContent = `${progressToUnlock}%`;
                    completion.append(percentage, ` to go on Aquarium ${createdAquariumCount}`);
                }
                tank.append(backgroundLayer, lifeLayer, waterline, previewState);
                details.append(aquariumLabel, completion);
                preview.append(tank, shelf, details);
                if (isCreatePlaceholder) {
                    for (let starNumber = 1; starNumber <= 4; starNumber++) {
                        const star = document.createElement("span");
                        star.className = `aquarium-preview-twinkle aquarium-preview-twinkle-${starNumber}`;
                        preview.appendChild(star);
                    }
                }

                const colors = window.aquariumColors.get(aquariumNumber);
                if (entry) {
                    const backgroundNumber = getAquariumBackgroundNumber(aquariumNumber);
                    const backgroundUrl = new URL(`../backgrounds/Aquarium_${backgroundNumber}.png`, document.baseURI);
                    backgroundLayer.style.backgroundColor = colors?.base ?? "#0086B6";
                    if (colors?.backgroundTint) {
                        backgroundLayer.style.setProperty(
                            "--aquarium-preview-background-tint-color",
                            colors.backgroundTint
                        );
                    }
                    backgroundLayer.style.setProperty(
                        "--aquarium-preview-background-image",
                        `url("${backgroundUrl.href}")`
                    );
                    tank.style.setProperty("--aquarium-sand-back", colors?.sandBack ?? "#dcae20");
                    tank.style.setProperty("--aquarium-sand-middle", colors?.sandMiddle ?? "#edc833");
                    tank.style.setProperty("--aquarium-sand-front", colors?.sandFront ?? "#ffeb70");
                }

                preview.addEventListener("click", event => {
                    selectAquarium(aquariumNumber, true);
                    if (event.detail === 0) void chooseSelectedAquarium();
                });
                preview.addEventListener("dblclick", event => {
                    event.preventDefault();
                    selectAquarium(aquariumNumber, false);
                    void chooseSelectedAquarium();
                });
                aquariumSelectorStage.appendChild(preview);

                numberButton.type = "button";
                numberButton.className = "aquarium-selector-number";
                numberButton.textContent = String(aquariumNumber);
                const buttonBackground = selectorNumberButtonColors[aquariumNumber] ?? colors?.base;
                if (!isCreatePlaceholder && buttonBackground) {
                    numberButton.style.setProperty("--aquarium-selector-number-background", buttonBackground);
                }
                numberButton.classList.toggle("is-create-number", isCreatePlaceholder);
                numberButton.addEventListener("click", () => selectAquarium(aquariumNumber, true));
                aquariumSelectorNumbers.appendChild(numberButton);

                if (entry && aquariumPreviewObserver) {
                    aquariumPreviewObserver.observe(preview);
                } else if (entry) {
                    preview.classList.add("is-preview-visible");
                    void loadAquariumPreview(entry, preview);
                }
            }

            selectAquarium(selectedAquariumNumber, !aquariumSelector.hidden);
        }

        function selectAquarium(aquariumNumber, scrollToPreview, playNavigationSound = true) {
            const previousAquariumNumber = selectedAquariumNumber;
            selectedAquariumNumber = aquariumNumber;
            if (playNavigationSound && !aquariumSelector.hidden && aquariumNumber !== previousAquariumNumber) {
                playSideNavigationSound(aquariumNumber < previousAquariumNumber ? "left" : "right");
            }
            syncAquariumPreviewAnimationRange();
            const isCreatePlaceholder = selectedAquariumNumber === createdAquariumCount + 1;
            const selectedPreview = aquariumSelectorStage.querySelector(
                `.aquarium-selector-preview[data-aquarium-number="${selectedAquariumNumber}"]`
            );
            aquariumSelectorStage.querySelectorAll(".aquarium-selector-preview").forEach(preview => {
                const isSelected = Number(preview.dataset.aquariumNumber) === selectedAquariumNumber;
                preview.classList.toggle("is-current", isSelected);
            });
            let selectedNumberButton = null;
            aquariumSelectorNumbers.querySelectorAll(".aquarium-selector-number").forEach(numberButton => {
                const isSelected = Number(numberButton.textContent) === selectedAquariumNumber;
                numberButton.classList.toggle("is-current", isSelected);
                if (isSelected) selectedNumberButton = numberButton;
            });
            aquariumSelectorTitleCreate.hidden = !isCreatePlaceholder;
            aquariumSelectorTitleCreate.textContent = isCreatePlaceholder ? "Create " : "";
            aquariumSelectorTitleNumber.textContent = String(selectedAquariumNumber);
            updateAquariumStatusProgress();

            if (selectedPreview && !isCreatePlaceholder) {
                const selectedEntry = aquariumEntries[selectedAquariumNumber - 1];
                if (selectedEntry && selectedPreview.dataset.previewState !== "loaded") {
                    void loadAquariumPreview(selectedEntry, selectedPreview);
                }
                if (scrollToPreview) {
                    selectedPreview.scrollIntoView({
                        behavior: "smooth",
                        block: "center"
                    });
                }
            } else if (scrollToPreview && selectedPreview) {
                selectedPreview.scrollIntoView({
                    behavior: "smooth",
                    block: "center"
                });
            }
            if (scrollToPreview && selectedNumberButton) {
                selectedNumberButton.scrollIntoView({
                    behavior: "smooth",
                    block: "nearest"
                });
            } else if (selectedNumberButton) {
                selectedNumberButton.scrollIntoView({ behavior: "auto", block: "nearest" });
            }
        }

        let lastAquariumListScrollSoundAt = 0;
        function playAquariumListScrollSound(direction) {
            if (aquariumSelector.hidden) return;

            const maxScrollTop = aquariumSelectorStage.scrollHeight - aquariumSelectorStage.clientHeight;
            const canScroll = direction < 0
                ? aquariumSelectorStage.scrollTop > 0
                : aquariumSelectorStage.scrollTop < maxScrollTop;
            const now = performance.now();
            if (!canScroll || now - lastAquariumListScrollSoundAt < 180) return;

            lastAquariumListScrollSoundAt = now;
            playSideNavigationSound(direction < 0 ? "left" : "right");
        }

        aquariumSelectorStage.addEventListener("wheel", event => {
            if (event.deltaY !== 0) playAquariumListScrollSound(Math.sign(event.deltaY));
        }, { passive: true });

        let aquariumStageTouchY = null;
        aquariumSelectorStage.addEventListener("touchstart", event => {
            aquariumStageTouchY = event.touches[0]?.clientY ?? null;
        }, { passive: true });
        aquariumSelectorStage.addEventListener("touchmove", event => {
            const touchY = event.touches[0]?.clientY;
            if (touchY === undefined || aquariumStageTouchY === null) return;

            const scrollDirection = aquariumStageTouchY - touchY;
            if (Math.abs(scrollDirection) < 8) return;
            aquariumStageTouchY = touchY;
            playAquariumListScrollSound(Math.sign(scrollDirection));
        }, { passive: true });
        aquariumSelectorStage.addEventListener("touchend", () => { aquariumStageTouchY = null; }, { passive: true });
        aquariumSelectorStage.addEventListener("touchcancel", () => { aquariumStageTouchY = null; }, { passive: true });

        aquariumSelectorStage.addEventListener("scroll", () => {
            if (aquariumScrollSyncFrame) return;
            aquariumScrollSyncFrame = window.requestAnimationFrame(() => {
                aquariumScrollSyncFrame = 0;
                if (aquariumSelector.hidden) return;
                const stageBounds = aquariumSelectorStage.getBoundingClientRect();
                const stageCenter = stageBounds.top + stageBounds.height / 2;
                const nearestPreview = [...aquariumSelectorStage.querySelectorAll(".aquarium-selector-preview")]
                    .reduce((nearest, preview) => {
                        const bounds = preview.getBoundingClientRect();
                        const distance = Math.abs(bounds.top + bounds.height / 2 - stageCenter);
                        return !nearest || distance < nearest.distance
                            ? { preview, distance }
                            : nearest;
                    }, null);
                const nearestAquariumNumber = Number(nearestPreview?.preview.dataset.aquariumNumber);
                if (Number.isInteger(nearestAquariumNumber) && nearestAquariumNumber !== selectedAquariumNumber) {
                    selectAquarium(nearestAquariumNumber, false, false);
                }
            });
        }, { passive: true });

        function showAquariumUnlockMessage(requiredAquariumNumber) {
            aquariumUnlockMessage.textContent =
                `Another aquarium can not be made until Aquarium ${requiredAquariumNumber} reaches 100%.`;
            aquariumUnlockPopup.hidden = false;
            aquariumUnlockClose.focus();
        }

        function closeAquariumUnlockMessage() {
            aquariumUnlockPopup.hidden = true;
            aquariumSelectorStage.querySelector(".aquarium-selector-preview.is-current")?.focus();
        }

        function closeAquariumSelector(restoreFocus = true) {
            aquariumPreviewObserver?.disconnect();
            aquariumSelectorStage.querySelectorAll(".aquarium-selector-preview").forEach(preview => {
                setAquariumPreviewAnimations(preview, false);
            });
            playAquariumMenuSound(false);
            stopAquariumListMusic(true);
            aquariumSelector.classList.remove("is-open");
            aquariumSelector.inert = true;
            gameShell.inert = false;
            gameShell.classList.remove("aquarium-selector-open");
            document.body.classList.remove("aquarium-selector-open");
            window.setTimeout(() => {
                if (!aquariumSelector.classList.contains("is-open")) {
                    aquariumSelector.hidden = true;
                }
            }, 560);
            if (restoreFocus) aquariumListButton.focus();
        }

        function moveAquariumSelection(direction) {
            const nextAquariumNumber = selectedAquariumNumber + direction;
            if (nextAquariumNumber < 1 || nextAquariumNumber > createdAquariumCount + 1) return;
            selectAquarium(nextAquariumNumber, true);
        }

        aquariumListButton.addEventListener("click", async () => {
            try {
                await loadAquariumEntries();
            } catch (error) {
                console.error("Could not load aquarium list.", error);
                window.alert(error instanceof Error ? error.message : "Could not load aquariums.");
                return;
            }

            setAquariumOpen(false);
            playAquariumListMusic();
            playAquariumMenuSound(true);
            renderAquariumSelector();
            window.clearTimeout(aquariumSelectorIntroTimeout);
            aquariumSelector.classList.remove("is-intro-complete");
            aquariumSelector.hidden = false;
            aquariumSelector.inert = false;
            layoutAquariumSelectorNumbers();
            selectAquarium(selectedAquariumNumber, false);
            aquariumSelector.classList.remove("is-open");
            gameShell.inert = true;
            gameShell.classList.add("aquarium-selector-open");
            document.body.classList.add("aquarium-selector-open");
            window.requestAnimationFrame(() => aquariumSelector.classList.add("is-open"));
            aquariumSelectorIntroTimeout = window.setTimeout(() => {
                if (aquariumSelector.classList.contains("is-open")) {
                    selectAquarium(selectedAquariumNumber, true);
                    aquariumSelector.classList.add("is-intro-complete");
                }
            }, 600);
            aquariumSelectorStage.querySelector(".aquarium-selector-preview.is-current")?.focus();
        });

        aquariumSelectorClose.addEventListener("click", () => closeAquariumSelector());
        aquariumUnlockClose.addEventListener("click", closeAquariumUnlockMessage);
        aquariumUnlockPopup.addEventListener("click", event => {
            if (event.target === aquariumUnlockPopup) closeAquariumUnlockMessage();
        });
        async function chooseSelectedAquarium() {
            if (aquariumChoiceInProgress) return;
            aquariumChoiceInProgress = true;
            const aquariumNumber = selectedAquariumNumber;
            const isCreatingAquarium = aquariumNumber === createdAquariumCount + 1;
            if (isCreatingAquarium) {
                try {
                    const response = await fetch(`/Aquarium/CreateNewAquarium?aquariumNumber=${aquariumNumber}`, {
                        method: "POST"
                    });
                    if (!response.ok) {
                        const message = await response.text();
                        const unlockMessage = message.match(
                            /Another aquarium can not be made until aquarium (\d+) reaches 100%\./i
                        );
                        if (unlockMessage) {
                            aquariumChoiceInProgress = false;
                            showAquariumUnlockMessage(Number(unlockMessage[1]));
                            return;
                        }
                        throw new Error(message || `Could not create aquarium (${response.status}).`);
                    }
                    const createdAquarium = await response.json();
                    aquariumEntries.push(createdAquarium);
                    createdAquariumCount = aquariumEntries.length;
                    canCreateNextAquarium = createdAquarium.canCreateNextAquarium
                        ?? Number(createdAquarium.completionPercentage) >= 100;
                    renderAquariumSelector();
                    selectAquarium(aquariumNumber, false);
                } catch (error) {
                    aquariumChoiceInProgress = false;
                    console.error("Could not create aquarium.", error);
                    window.alert(error instanceof Error ? error.message : "Could not create aquarium.");
                    return;
                }
            }
            localStorage.setItem(selectedAquariumStorageKey, String(aquariumNumber));

            playAquariumMenuSound(false);
            const currentPreview = aquariumSelectorStage.querySelector(
                `.aquarium-selector-preview[data-aquarium-number="${aquariumNumber}"]`
            );
            if (!currentPreview) {
                aquariumChoiceInProgress = false;
                console.error("The selected aquarium preview could not be found.");
                window.alert("Could not open the selected aquarium. Please try again.");
                return;
            }
            const previewTank = currentPreview.querySelector(".aquarium-preview-tank");
            const previewBackground = previewTank?.querySelector(".aquarium-preview-background");
            if (!previewTank || !previewBackground) {
                aquariumChoiceInProgress = false;
                console.error("The selected aquarium preview has no tank background to zoom into.");
                window.alert("Could not open the selected aquarium. Please try again.");
                return;
            }
            stopAquariumListMusic();
            const destination = new URL(aquariumLink.href);
            destination.searchParams.set("from", "selector");
            destination.searchParams.set("aquarium", String(aquariumNumber));
            const navigate = () => window.location.assign(destination.href);
            if (isCreatingAquarium) {
                destination.searchParams.set("newAquarium", "true");
                aquariumSelector.classList.add("is-fading-to-black");
                window.setTimeout(navigate, 650);
                return;
            }

            aquariumSelector.classList.add("is-choosing");
            const zoomDuration = 850;
            const tankBounds = previewTank.getBoundingClientRect();
            if (tankBounds.width <= 0 || tankBounds.height <= 0) {
                aquariumSelector.classList.remove("is-choosing");
                aquariumChoiceInProgress = false;
                console.error("The selected aquarium preview has no visible size.");
                window.alert("Could not open the selected aquarium. Please try again.");
                return;
            }
            const zoomScale = Math.max(
                window.innerWidth / tankBounds.width,
                window.innerHeight / tankBounds.height
            );
            previewTank.style.setProperty(
                "--aquarium-preview-center-x",
                `${tankBounds.left + tankBounds.width / 2}px`
            );
            previewTank.style.setProperty(
                "--aquarium-preview-center-y",
                `${tankBounds.top + tankBounds.height / 2}px`
            );
            previewTank.style.setProperty(
                "--aquarium-preview-target-center-x",
                `${window.innerWidth / 2}px`
            );
            previewTank.style.setProperty(
                "--aquarium-preview-target-center-y",
                `${window.innerHeight / 2}px`
            );
            previewTank.style.setProperty("--aquarium-preview-width", `${tankBounds.width}px`);
            previewTank.style.setProperty("--aquarium-preview-height", `${tankBounds.height}px`);
            previewTank.style.setProperty("--aquarium-preview-zoom-scale", String(zoomScale));
            previewBackground.style.setProperty(
                "--aquarium-preview-background-width",
                `${tankBounds.width}px`
            );
            previewBackground.style.setProperty(
                "--aquarium-preview-background-height",
                `${tankBounds.height}px`
            );
            previewBackground.style.setProperty(
                "--aquarium-preview-background-target-width",
                `${window.innerWidth / zoomScale}px`
            );
            previewBackground.style.setProperty(
                "--aquarium-preview-background-target-height",
                `${window.innerHeight / zoomScale}px`
            );
            document.body.appendChild(previewTank);
            previewTank.classList.add("is-zooming");
            previewBackground.classList.add("is-zooming");
            void previewTank.offsetWidth;
            window.requestAnimationFrame(() => {
                previewTank.classList.add("is-zooming-active");
                previewBackground.classList.add("is-zooming-active");
            });
            window.setTimeout(navigate, zoomDuration + 100);
        }
        aquariumSelector.addEventListener("keydown", event => {
            if (aquariumChoiceInProgress) {
                event.preventDefault();
                return;
            }
            if (event.key === "Escape" && !aquariumUnlockPopup.hidden) {
                event.preventDefault();
                closeAquariumUnlockMessage();
                return;
            }
            if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
                event.preventDefault();
                moveAquariumSelection(-1);
            } else if (event.key === "ArrowRight" || event.key === "ArrowDown") {
                event.preventDefault();
                moveAquariumSelection(1);
            } else if (event.key === "Escape") {
                event.preventDefault();
                closeAquariumSelector();
            }
        });
        aquariumSelector.addEventListener("click", event => {
            if (event.target === aquariumSelector) closeAquariumSelector();
        });

        loadAquariumEntries()
            .then(updateAquariumStatusProgress)
            .catch(error => console.error("Could not load aquarium status progress.", error));

        aquariumSelector.inert = true;
        if (new URLSearchParams(window.location.search).get("openAquariumList") === "true") {
            aquariumListButton.click();
        }
    }

    positionTabCarousel("daily");
    setAquariumPercent(aquariumStatus.dataset.percent);
    loadCoinBalance();
    window.setAquariumPercent = setAquariumPercent;

    const aquariumLink = document.querySelector(".aquarium-tab a");
    aquariumLink.addEventListener("click", event => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        const selectedAquariumNumber = Number(localStorage.getItem(selectedAquariumStorageKey));
        const destination = new URL(aquariumLink.href);
        destination.searchParams.set("aquarium", String(isValidAquariumNumber(selectedAquariumNumber) ? selectedAquariumNumber : 1));
        gameShell.classList.add("aquarium-transition");
        const transitionDuration = 950;
        window.setTimeout(() => window.location.assign(destination.href), transitionDuration);
    });
}

if (document.body.classList.contains("task-menu-page") && ["aquarium", "quiz"].includes(new URLSearchParams(window.location.search).get("from"))) {
    document.body.classList.add("task-menu-enter", "task-menu-transitioning");
    void gameShell.offsetWidth;
    window.requestAnimationFrame(() => {
        document.body.classList.remove("task-menu-enter");
        document.body.classList.add("task-menu-fading");
        const transitionDuration = 1150;
        document.documentElement.classList.remove("task-menu-return");
        document.body.classList.add("task-menu-ready");
        playSideTabEntranceSound();
        window.setTimeout(() => document.body.classList.remove("task-menu-transitioning", "task-menu-fading"), transitionDuration);
    });
}

const taskQuizLink = document.querySelector(".task-quiz-link");
const signOutButton = document.querySelector("#signOutButton");
const signOutDialog = document.querySelector("#signOutDialog");
const cancelSignOutButton = document.querySelector("#cancelSignOutButton");

if (signOutButton && signOutDialog && cancelSignOutButton) {
    signOutButton.addEventListener("click", () => {
        playElementsTransitionSound("in");
        signOutDialog.showModal();
    });
    cancelSignOutButton.addEventListener("click", () => signOutDialog.close());
    signOutDialog.addEventListener("click", event => {
        if (event.target === signOutDialog) signOutDialog.close();
    });
    signOutDialog.addEventListener("close", () => {
        playElementsTransitionSound("out");
        signOutButton.focus({ preventScroll: true });
    });

    const signOutLink = signOutDialog.querySelector(".sign-out-confirm");
    signOutLink?.addEventListener("click", event => {
        if (event.defaultPrevented || event.button !== 0 ||
            event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

        event.preventDefault();
        const destination = signOutLink.href;
        signOutDialog.close();
        playAccountExitTransition("See you soon!", destination).catch(error => {
            console.error("Could not run the sign-out transition.", error);
            window.location.assign(destination);
        });
    });
}

window.startTaskMenuExitTransition = function (destination) {
    window.saveTaskMenuMusicHandoff(taskMenuMusicPlayer);
    document.documentElement.classList.add("task-quiz-transition-exiting");
    document.body.classList.add("task-quiz-transition-exiting");
    window.setTimeout(() => window.location.assign(destination.href), 1500);
};

taskQuizLink?.addEventListener("click", event => {
    if (event.defaultPrevented || event.button !== 0 ||
        event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

    event.preventDefault();
    const destination = new URL(taskQuizLink.href);
    destination.searchParams.set("from", "task");
    sessionStorage.setItem("innerTide.taskToQuizTransition", "true");
    window.startTaskMenuExitTransition(destination);
});

let closeActiveAquariumMenu = null;

if (["aquarium", "quiz"].includes(new URLSearchParams(window.location.search).get("from"))) {
    document.documentElement.classList.add("task-menu-return");
}

if (taskList) {
    getTaskData().catch(error => {
        console.error("Could not load tasks.", error);
        taskList.textContent = "Could not load tasks.";
    });
}
