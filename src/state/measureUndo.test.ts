import { beforeEach, describe, expect, it } from "vitest";
import { useApp } from "./appStore";

const st = () => useApp.getState();
const pts = () => st().measure.lines.map((l) => l.points.length);

describe("measurement undo / redo", () => {
  beforeEach(() => {
    useApp.setState({ measure: { lines: [], open: false }, measureUndo: [], measureRedo: [], activeTool: "measure" });
  });

  it("undoes points one by one and redoes them", () => {
    st().addMeasurePoint({ lon: 35, lat: 32 });
    st().addMeasurePoint({ lon: 35.1, lat: 32 });
    st().addMeasurePoint({ lon: 35.2, lat: 32 });
    expect(pts()).toEqual([3]);
    expect(st().undoMeasure()).toBe(true);
    expect(pts()).toEqual([2]);
    expect(st().undoMeasure()).toBe(true);
    expect(pts()).toEqual([1]);
    expect(st().redoMeasure()).toBe(true);
    expect(pts()).toEqual([2]);
    // the next point continues the restored line
    st().addMeasurePoint({ lon: 35.3, lat: 32 });
    expect(pts()).toEqual([3]);
    expect(st().measureRedo).toEqual([]); // a new change drops what was undone
  });

  it("undoes 'קו חדש', deleting a line and clearing", () => {
    st().addMeasurePoint({ lon: 35, lat: 32 });
    st().finishMeasureLine();
    st().addMeasurePoint({ lon: 35.1, lat: 32 });
    expect(pts()).toEqual([1, 1]);
    st().undoMeasure(); // the second line's point
    st().undoMeasure(); // "קו חדש": the first line is open again
    expect(st().measure.open).toBe(true);
    st().addMeasurePoint({ lon: 35.1, lat: 32 });
    expect(pts()).toEqual([2]);

    st().removeMeasureLine(st().measure.lines[0].id);
    expect(pts()).toEqual([]);
    st().undoMeasure();
    expect(pts()).toEqual([2]);

    st().clearMeasure();
    st().undoMeasure();
    expect(pts()).toEqual([2]);
  });

  it("with the tool off, an undone line is not reopened; nothing to undo → false", () => {
    st().addMeasurePoint({ lon: 35, lat: 32 });
    st().addMeasurePoint({ lon: 35.1, lat: 32 });
    useApp.setState({ activeTool: "none" });
    st().undoMeasure();
    expect(st().measure.open).toBe(false);
    st().undoMeasure();
    expect(st().undoMeasure()).toBe(false);
    expect(pts()).toEqual([]);
  });

  it("changing mode forgets the measurement history", () => {
    useApp.setState({ mode: "free" });
    st().addMeasurePoint({ lon: 35, lat: 32 });
    st().setMode("tutorial");
    expect(st().measureUndo).toEqual([]);
    expect(st().undoMeasure()).toBe(false);
  });
});
