const setupResultProgressBars = Array.from(document.querySelectorAll(".setup-results-progress[data-target-value]"));

if (setupResultProgressBars.length > 0) {
    const targets = setupResultProgressBars.map(progress => ({
        progress,
        value: Number(progress.dataset.targetValue),
        previous: progress.dataset.hasChange === "true"
            ? Number(progress.dataset.previousValue)
            : null,
        fill: progress.querySelector(".setup-results-progress-fill"),
        change: progress.querySelector(".setup-results-progress-change")
    }));

    if (targets.some(({ value, previous, fill }) =>
        !Number.isFinite(value) || value < 0 || value > 100 ||
        (previous !== null && (!Number.isFinite(previous) || previous < 0 || previous > 100)) ||
        !fill)) {
        throw new RangeError("Setup result progress values must be between 0 and 100.");
    }

    function renderProgressBars(progress) {
        targets.forEach(({ progress: bar, value, previous, fill, change }) => {
            const start = previous === null ? 0 : previous;
            const end = previous === null ? value : Math.min(previous, value);
            const fillValue = start + (end - start) * progress;
            fill.style.width = `${fillValue}%`;
            if (change) {
                change.style.left = `${Math.min(previous, value)}%`;
                change.style.width = `${Math.abs(value - previous) * progress}%`;
            }
        });
    }

    if (isReducedMotionEnabled()) {
        renderProgressBars(1);
    } else {
        const duration = 900;
        const startTime = performance.now();

        function animateProgressBars(now) {
            const linearProgress = Math.min(1, (now - startTime) / duration);
            renderProgressBars(1 - Math.pow(1 - linearProgress, 3));
            if (linearProgress < 1) window.requestAnimationFrame(animateProgressBars);
        }

        window.requestAnimationFrame(animateProgressBars);
    }
}

const innerTideCategories = Array.from(document.querySelectorAll(".setup-results-category[data-category-name]"))
    .map(category => {
        const progress = category.querySelector(".setup-results-progress");
        return {
            name: category.dataset.categoryName,
            value: Number(category.dataset.categoryPercentage),
            previous: progress?.dataset.hasChange === "true"
                ? Number(progress.dataset.previousValue)
                : null
        };
    })
    .filter(category =>
        Number.isFinite(category.value) && category.value >= 0 && category.value <= 100 &&
        (category.previous === null ||
            Number.isFinite(category.previous) && category.previous >= 0 && category.previous <= 100));

function updateGraphChangeLegends(categories) {
    const hasChanges = categories.some(category => category.previous !== null);
    document.querySelectorAll('[data-chart-change-legend="balance"], [data-chart-change-legend="comparison"]').forEach(legend => {
        legend.hidden = !hasChanges;
    });
}

function createSvgElement(tagName, attributes = {}) {
    const element = document.createElementNS("http://www.w3.org/2000/svg", tagName);
    Object.entries(attributes).forEach(([name, value]) => element.setAttribute(name, String(value)));
    return element;
}

function renderRadarChart(categories) {
    const svg = document.getElementById("inner-tide-radar-chart");
    if (!svg || categories.length < 3) return;

    const centerX = 210;
    const centerY = 180;
    const radius = 118;
    const count = categories.length;
    const angleStep = (Math.PI * 2) / count;

    const pointAt = (index, scale) => {
        const angle = -Math.PI / 2 + index * angleStep;
        return {
            x: centerX + Math.cos(angle) * radius * scale,
            y: centerY + Math.sin(angle) * radius * scale
        };
    };

    [0.25, 0.5, 0.75, 1].forEach(scale => {
        const points = categories.map((_, index) => {
            const point = pointAt(index, scale);
            return `${point.x},${point.y}`;
        }).join(" ");
        svg.appendChild(createSvgElement("polygon", {
            points,
            fill: "none",
            stroke: "rgba(230, 190, 248, .28)",
            "stroke-width": scale === 1 ? "1.5" : "1"
        }));
    });

    categories.forEach((category, index) => {
        const axisPoint = pointAt(index, 1);
        svg.appendChild(createSvgElement("line", {
            x1: centerX,
            y1: centerY,
            x2: axisPoint.x,
            y2: axisPoint.y,
            stroke: "rgba(230, 190, 248, .18)",
            "stroke-width": "1"
        }));

        const labelPoint = pointAt(index, 1.22);
        const label = createSvgElement("text", {
            x: labelPoint.x,
            y: labelPoint.y,
            fill: "rgba(247, 244, 255, .82)",
            "font-size": "10",
            "font-family": "Neuropolx, sans-serif",
            "text-anchor": labelPoint.x < centerX - 12 ? "end" : labelPoint.x > centerX + 12 ? "start" : "middle",
            "dominant-baseline": "middle"
        });
        label.textContent = category.name;
        svg.appendChild(label);
    });

    const dataPoints = categories.map((category, index) => {
        const point = pointAt(index, category.value / 100);
        return `${point.x},${point.y}`;
    }).join(" ");

    svg.appendChild(createSvgElement("polygon", {
        points: dataPoints,
        fill: "rgba(214, 159, 255, .28)",
        stroke: "#d69fff",
        "stroke-width": "3",
        "stroke-linejoin": "round",
        "filter": "drop-shadow(0 0 5px rgba(214,159,255,.7))"
    }));

    const previousCategories = categories.some(category => category.previous !== null);
    if (previousCategories) {
        const previousPoints = categories.map((category, index) => {
            const point = pointAt(index, (category.previous ?? category.value) / 100);
            return `${point.x},${point.y}`;
        }).join(" ");

        svg.appendChild(createSvgElement("polygon", {
            points: previousPoints,
            fill: "none",
            stroke: "#f3c079",
            "stroke-width": "2",
            "stroke-dasharray": "5 4",
            "stroke-linejoin": "round"
        }));

        categories.forEach((category, index) => {
            if (category.previous === null) return;
            const point = pointAt(index, category.previous / 100);
            svg.appendChild(createSvgElement("circle", {
                cx: point.x,
                cy: point.y,
                r: "4",
                fill: "#f3c079",
                stroke: "#39214e",
                "stroke-width": "2"
            }));
        });
    }

    categories.forEach((category, index) => {
        const point = pointAt(index, category.value / 100);
        svg.appendChild(createSvgElement("circle", {
            cx: point.x,
            cy: point.y,
            r: "4",
            fill: "#f1cdff",
            stroke: "#7045a8",
            "stroke-width": "2"
        }));
    });
}

function renderRanking(categories) {
    const ranking = document.getElementById("inner-tide-ranking");
    if (!ranking) return;

    const strongest = [...categories]
        .sort((a, b) => b.value - a.value)
        .slice(0, 5);
    const previousStrongest = [...categories]
        .sort((a, b) => (b.previous ?? b.value) - (a.previous ?? a.value))
        .slice(0, 5);
    const newTopStrength = strongest.find(category =>
        category.previous !== null && !previousStrongest.includes(category));
    const changeLegend = ranking.closest(".setup-results-rank-card")
        ?.querySelector('[data-chart-change-legend="strengths"]');
    if (changeLegend) changeLegend.hidden = !newTopStrength;

    const rankingItems = strongest.map((category, index) => ({
        category,
        label: `${index + 1}. ${category.name}`,
        isNewTopStrength: category === newTopStrength
    }));

    ranking.replaceChildren();
    rankingItems.forEach(({ category, label, isNewTopStrength }) => {
        const row = document.createElement("div");
        row.className = `setup-results-ranking-row${isNewTopStrength ? " updated" : ""}`;

        const heading = document.createElement("div");
        heading.className = "setup-results-ranking-heading";

        const name = document.createElement("span");
        name.textContent = label;
        const value = document.createElement("strong");
        if (!isNewTopStrength) {
            value.textContent = `${category.value}%`;
        } else {
            const difference = category.value - category.previous;
            value.textContent = `${category.previous}% → ${category.value}% (${difference > 0 ? "+" : ""}${difference}%)`;
        }
        heading.append(name, value);

        const track = document.createElement("div");
        track.className = "setup-results-ranking-track";
        track.setAttribute("role", "img");
        track.setAttribute("aria-label", !isNewTopStrength
            ? `${category.name}: ${category.value}%`
            : `${category.name}: ${category.previous}% previously, ${category.value}% currently`);
        const fill = document.createElement("span");
        fill.className = "setup-results-ranking-fill";
        fill.style.width = `${category.value}%`;
        track.appendChild(fill);
        if (isNewTopStrength) {
            const previousMarker = document.createElement("span");
            previousMarker.className = "setup-results-ranking-previous";
            previousMarker.style.left = `${category.previous}%`;
            track.appendChild(previousMarker);
        }

        row.append(heading, track);
        ranking.appendChild(row);
    });
}

function renderCategoryComparison(categories) {
    const comparison = document.getElementById("inner-tide-category-comparison");
    if (!comparison) return;

    const height = 250;
    const left = 48;
    const right = 18;
    const top = 24;
    const baseline = 185;
    const slotWidth = 88;
    const barWidth = 46;
    const chartWidth = Math.max(
        comparison.parentElement.clientWidth,
        left + categories.length * slotWidth + right
    );
    const plotWidth = chartWidth - left - right;
    const plotHeight = baseline - top;
    const colors = ["#d69fff", "#a86bc9", "#efb0f5", "#8c78d8", "#bd76c7", "#e68ccb"];

    comparison.replaceChildren();
    comparison.setAttribute("viewBox", `0 0 ${chartWidth} ${height}`);
    comparison.setAttribute("width", String(chartWidth));
    comparison.setAttribute("height", String(height));
    comparison.setAttribute("role", "img");
    comparison.setAttribute("aria-label", `Category comparison bar chart: ${categories.map(category => `${category.name} ${category.value}%`).join(", ")}`);

    [0, 20, 40, 60, 80, 100].forEach(value => {
        const y = baseline - (value / 100) * plotHeight;
        comparison.appendChild(createSvgElement("line", {
            x1: left,
            y1: y,
            x2: left + plotWidth,
            y2: y,
            stroke: value === 0 ? "rgba(247, 244, 255, .65)" : "rgba(230, 190, 248, .2)",
            "stroke-width": value === 0 ? "1.5" : "1"
        }));

        const tick = createSvgElement("text", {
            x: left - 10,
            y: y + 4,
            fill: "rgba(247, 244, 255, .72)",
            "font-size": "11",
            "font-family": "Neuropolx, sans-serif",
            "text-anchor": "end"
        });
        tick.textContent = String(value);
        comparison.appendChild(tick);
    });

    comparison.appendChild(createSvgElement("line", {
        x1: left,
        y1: top,
        x2: left,
        y2: baseline,
        stroke: "rgba(247, 244, 255, .65)",
        "stroke-width": "1.5"
    }));

    categories.forEach((category, index) => {
        const centerX = left + index * slotWidth + slotWidth / 2;
        const hasPrevious = category.previous !== null;
        const currentBarHeight = (category.value / 100) * plotHeight;
        const currentBarY = baseline - currentBarHeight;
        const previousBarHeight = hasPrevious ? (category.previous / 100) * plotHeight : 0;
        const previousBarY = baseline - previousBarHeight;
        const displayedBarWidth = hasPrevious ? 22 : barWidth;

        if (hasPrevious) {
            comparison.appendChild(createSvgElement("rect", {
                x: centerX - 25,
                y: previousBarY,
                width: displayedBarWidth,
                height: previousBarHeight,
                rx: "4",
                fill: "#f3c079"
            }));
        }

        comparison.appendChild(createSvgElement("rect", {
            x: hasPrevious ? centerX + 3 : centerX - barWidth / 2,
            y: currentBarY,
            width: displayedBarWidth,
            height: currentBarHeight,
            rx: "4",
            fill: colors[index % colors.length]
        }));

        const valueLabel = createSvgElement("text", {
            x: centerX,
            y: Math.max(top - 3, Math.min(currentBarY, previousBarY) - 7),
            fill: "#fff",
            "font-size": hasPrevious ? "9" : "11",
            "font-family": "Neuropolx, sans-serif",
            "text-anchor": "middle"
        });
        valueLabel.textContent = hasPrevious
            ? `${category.previous}% → ${category.value}%`
            : `${category.value}%`;
        comparison.appendChild(valueLabel);

        const categoryLabel = createSvgElement("text", {
            x: centerX,
            y: baseline + 18,
            fill: "rgba(247, 244, 255, .82)",
            "font-size": "10",
            "font-family": "Neuropolx, sans-serif",
            "text-anchor": "middle"
        });
        categoryLabel.textContent = category.name;
        comparison.appendChild(categoryLabel);
    });
}

if (innerTideCategories.length > 0) {
    updateGraphChangeLegends(innerTideCategories);
    renderRadarChart(innerTideCategories);
    renderRanking(innerTideCategories);
    renderCategoryComparison(innerTideCategories);
}
