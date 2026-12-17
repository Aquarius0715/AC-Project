// @vitest-environment jsdom
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { BarChart, LineChart, UtilizationBar } from "@ac/web/components/ui";

// jsdom lays nothing out: give the chart's box a size, as a browser would, so that Recharts draws (the legend stays 0 high).
// Recharts 3.11.3 reads the layout size (clientWidth, clientHeight), the versions before it the bounding box.
const box = (width: number, height: number) => ({ width, height, top: 0, left: 0, right: width, bottom: height, x: 0, y: 0, toJSON: () => ({}) });
const isChart = (element: Element) => element.classList.contains("recharts-responsive-container");
beforeAll(() => {
  vi.stubGlobal("ResizeObserver", class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn(); }); // jsdom has none
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
    return isChart(this) ? box(600, 200) : box(0, 0);
  });
  vi.spyOn(Element.prototype, "clientWidth", "get").mockImplementation(function (this: Element) { return isChart(this) ? 600 : 0; });
  vi.spyOn(Element.prototype, "clientHeight", "get").mockImplementation(function (this: Element) { return isChart(this) ? 200 : 0; });
});
afterEach(cleanup);
afterAll(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

// the keyboard layer of Recharts moves the tooltip along the points: focus it and press the right arrow once
const hover = (layer: HTMLElement) => {
  fireEvent.focus(layer);
  fireEvent.keyDown(layer, { key: "ArrowRight" });
};

// the drawn pieces of a path: a move followed by at least one line (a lone move draws nothing)
const pieces = (d: string | null) => (d ?? "").split("M").filter((x) => x.includes("L")).length;

// The charts on shadcn/ui's chart and Recharts (DEC-75, IR403): what each one draws, and its name for assistive technology
describe("charts", () => {
  it("never joins a line across missing readings, and draws a reading between two gaps as a dot", () => {
    const { container } = render(<LineChart points={[1, 2, null, 4, 5, null, 7]} threshold={6} shadeGaps />);
    expect(screen.getByRole("application", { name: "Line chart" })).toBeTruthy(); // Recharts' keyboard layer moves the tooltip
    const line = container.querySelector(".recharts-line-curve");
    expect(pieces(line?.getAttribute("d") ?? null)).toBe(2); // 1–2 and 4–5; 7 stands alone
    expect(container.querySelectorAll(":scope svg circle")).toHaveLength(1); // Recharts draws the dots in a layer of their own
    expect(container.querySelectorAll(".recharts-reference-area")).toHaveLength(2); // both gaps shaded
    expect(container.querySelectorAll(".recharts-reference-line")).toHaveLength(1); // the threshold
  });

  // IR689: what the values are, when, and several lines in one chart
  it("draws one line per series, a second axis for another unit, and names the series in a legend", () => {
    const { container } = render(<LineChart height={200} labels={["a", "b", "c"]} series={[
      { name: "CO₂", unit: "ppm", points: [500, 800, 1200], threshold: 1000 },
      { name: "Temperature", unit: "°C", points: [24, 25, 26], axis: "right" },
    ]} />);
    expect(container.querySelectorAll(".recharts-line-curve")).toHaveLength(2);
    expect(container.querySelectorAll(".recharts-yAxis")).toHaveLength(2);
    expect(container.querySelectorAll(".recharts-reference-line")).toHaveLength(1); // the CO₂ guide, on the CO₂ axis
    expect([...(container.querySelector(":scope .recharts-legend-wrapper > div")?.children ?? [])].map((x) => x.textContent)).toStrictEqual(["CO₂ (ppm) · left axis", "Temperature (°C) · right axis"]);
    expect(container.textContent).toContain("ppm");
    expect(container.textContent).toContain("°C");
  });

  // the lines and bars draw var(--color-<key>): the container's style attribute carries the colours (no <style>, CSP)
  it("gives each series its colour as a custom property on the chart", () => {
    const { container } = render(<LineChart labels={["a", "b"]} series={[{ name: "A", points: [1, 2] }, { name: "B", points: [2, 3], color: "#123456" }]} />);
    const chart = container.querySelector<HTMLElement>("[data-slot=chart]");
    expect(chart?.style.getPropertyValue("--color-v0")).toBe("var(--color-primary)");
    expect(chart?.style.getPropertyValue("--color-v1")).toBe("#123456");
    expect(container.querySelector("style")).toBeNull();
  });

  it("shows the time, the name and the value with its unit in the tooltip", () => {
    const { container } = render(<LineChart height={200} times={["Mon 9 Nov, 15:00–15:05", "Mon 9 Nov, 15:05–15:10", "Mon 9 Nov, 15:10–15:15"]} series={[
      { name: "CO₂", unit: "ppm", points: [500, 800, 1200], format: (v) => String(Math.round(v)) },
      { name: "Temperature", unit: "°C", points: [24, 25.5, null], axis: "right" },
    ]} />);
    hover(screen.getByRole("application", { name: "Line chart" }));
    const text = container.ownerDocument.body.textContent;
    expect(text).toContain("Mon 9 Nov, 15:05–15:10");
    expect(text).toContain("CO₂");
    expect(text).toContain("800 ppm");
    expect(text).toContain("Temperature");
    expect(text).toContain("25.5 °C");
  });

  it("names a single line in the tooltip too, not just \"Value\"", () => {
    const { container } = render(<LineChart height={200} name="Humidity" times={["t0", "t1"]} points={[40, 50]} />);
    hover(screen.getByRole("application", { name: "Line chart" }));
    const text = container.ownerDocument.body.textContent;
    expect([text.includes("Humidity"), text.includes("Value"), text.includes("t1")]).toStrictEqual([true, false, true]);
  });

  it("shades nothing and draws no gridline unless asked", () => {
    const { container } = render(<LineChart points={[3, null, 4, 5]} />);
    expect([container.querySelectorAll(".recharts-reference-area").length, container.querySelectorAll(".recharts-cartesian-grid").length]).toStrictEqual([0, 0]);
  });

  it("draws one bar per label and series, and names the series in a legend", () => {
    const { container } = render(<BarChart labels={["Mon", "Tue", "Wed"]} series={[[1, 2, 3], [2, 3, 4]]} names={["7 days before", "Last 7 days"]} unit="kWh" />);
    expect(screen.getByRole("application", { name: "Bar chart" })).toBeTruthy();
    expect(container.querySelectorAll(".recharts-bar-rectangle")).toHaveLength(6);
    expect([...(container.querySelector(":scope .recharts-legend-wrapper > div")?.children ?? [])].map((x) => x.textContent)).toStrictEqual(["7 days before", "Last 7 days"]);
    expect(container.textContent).toContain("kWh");
    const chart = container.querySelector<HTMLElement>("[data-slot=chart]");
    expect(chart?.style.getPropertyValue("--color-s0")).toBe("var(--chart-2)");
    expect(chart?.style.getPropertyValue("--color-s1")).toBe("var(--chart-1)");
  });

  it("labels a small scale with distinct ticks, not the same whole number twice", () => {
    const { container } = render(<BarChart labels={["a", "b"]} series={[[0.9, 0.4]]} />);
    // the value ticks are the numbers; the labels under the bars are the category names
    const ticks = [...container.querySelectorAll(".recharts-cartesian-axis-tick-value")].map((x) => x.textContent).filter((t) => /^\d/.test(t));
    expect(ticks.length).toBeGreaterThan(1);
    expect(new Set(ticks).size).toBe(ticks.length);
  });

  // UI/UX loop R12: the energy page drew a day without readings as a 0 kWh bar; a missing value is no bar and says so
  it("draws no bar for a missing value and marks a day no series has as no data", () => {
    const { container } = render(<BarChart labels={["Mon", "Tue", "Wed"]} series={[[1, null, null], [2, 3, null]]} names={["Baseline", "Actual"]} />);
    expect(container.querySelectorAll(".recharts-bar-rectangle")).toHaveLength(3);
    expect(container.textContent.match(/no data/g)).toHaveLength(1);
  });

  it("draws no legend for an unnamed series", () => {
    const { container } = render(<BarChart labels={["a", "b"]} series={[[1, 2]]} />);
    expect(container.querySelectorAll(".recharts-legend-wrapper")).toHaveLength(0);
  });

  it("names a progress bar and leaves an unknown value out", () => {
    render(<><UtilizationBar pct={40} tone="warn" label="Filter life" /><UtilizationBar pct={null} label="Unknown" /></>);
    const [known, unknown] = screen.getAllByRole("progressbar");
    expect([known?.getAttribute("aria-label"), known?.getAttribute("aria-valuenow"), unknown?.getAttribute("aria-label"), unknown?.getAttribute("aria-valuenow")]).toStrictEqual(["Filter life", "40", "Unknown", null]);
  });
});
