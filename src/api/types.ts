// Mirrors backend/app/models/schemas.py (see docs/DATA-CONTRACTS.md).

export type Severity = "error" | "warning" | "info";
export interface Issue {
  code: string;
  severity: Severity;
  message: string;
}

export type Containment = "INSIDE" | "TOUCHES_BOUNDARY" | "PARTIALLY_OUTSIDE" | "OUTSIDE" | "UNKNOWN";
export type DatasetStatus = "DEMO" | "UNVERIFIED" | "VERIFIED";
export type Role = "simulation_boundary" | "reference" | "student_answer" | "measurement" | "annotation";

export type Position = [number, number];
export type GeoJsonGeometry =
  | { type: "Point"; coordinates: Position }
  | { type: "MultiPoint"; coordinates: Position[] }
  | { type: "LineString"; coordinates: Position[] }
  | { type: "MultiLineString"; coordinates: Position[][] }
  | { type: "Polygon"; coordinates: Position[][] }
  | { type: "MultiPolygon"; coordinates: Position[][][] };

export type BBox = [number, number, number, number];

export interface Health {
  status: "ok";
  version: string;
  database: string;
  gdal_version: string;
  proj_version: string;
  offline: boolean;
}

export interface Dataset {
  id: string;
  name: string;
  source: string;
  version: string;
  status: DatasetStatus;
  horizontal_crs: string;
  vertical_datum: string | null;
  coverage_wkt: string | null;
  coverage_bbox: BBox | null;
  resolution_m: number | null;
  accuracy: Record<string, unknown>;
  license: Record<string, unknown>;
  acquisition_date: string | null;
  has_elevation: boolean;
  has_imagery: boolean;
  imagery_kind: "raster" | "demo_hillshade" | "dem_hillshade" | "none";
  /** raster imagery: deepest tile level with real detail – deeper levels are shown by enlarging it */
  imagery_max_level?: number | null;
  checksums: Record<string, string>;
}

export interface SimulationArea {
  id: string;
  name: string;
  original_wkt: string;
  original_geometry_type: string;
  source_crs: string;
  geometry_wkt: string;
  geometry_geojson: GeoJsonGeometry;
  bbox: BBox;
  representative_point: Position;
  area_m2: number;
  coverage_buffer_m: number;
  coverage_bbox: BBox;
  validation_status: string;
  validation_messages: Issue[];
  dataset_id: string | null;
  dataset_version: string | null;
  is_active: boolean;
  /** the fixed simulation area (seed/area.json): always present, active on start-up, not deletable */
  is_fixed?: boolean;
  /** where the map opens (W, S, E, N) – the fixed area's home view; null = the whole area */
  home_bbox?: number[] | null;
  is_demo: boolean;
  created_at: string;
  updated_at: string;
}

export interface Feature {
  id: string;
  role: Role;
  label: string;
  geometry_type: string;
  original_wkt: string | null;
  source_crs: string;
  geometry_wkt: string | null;
  geometry_geojson: GeoJsonGeometry | null;
  validity: "VALID" | "INVALID";
  validation_messages: Issue[];
  containment: Containment;
  parent_feature_id: string | null;
  simulation_area_id: string | null;
  dataset_id: string | null;
  import_batch_id: string | null;
  source_sheet: string | null;
  source_row: number | null;
  properties: Record<string, unknown>;
  revision: number;
  created_at: string;
  updated_at: string;
}

export interface SheetInfo {
  name: string;
  max_row: number;
  max_column: number;
  sample: (string | null)[][];
}

export interface UploadResult {
  token: string;
  file_name: string;
  file_sha256: string;
  sheets: SheetInfo[];
}

export interface ImportOptions {
  token: string;
  sheet: string | null;
  name_column: string;
  geometry_column: string;
  header_rows: number | null;
  source_crs: string;
  crs_confirmed: boolean;
  boundary_name: string | null;
}

export interface PreviewRow {
  sheet: string;
  row_number: number;
  name: string;
  original_wkt: string;
  geometry_type: string | null;
  vertex_count: number | null;
  validity: "VALID" | "INVALID";
  is_boundary: boolean;
  containment: Containment;
  issues: Issue[];
  geometry_geojson: GeoJsonGeometry | null;
}

export interface Preview {
  sheet: string;
  header_rows: number;
  source_crs: string;
  boundary_name: string;
  can_commit: boolean;
  file_issues: Issue[];
  boundary_issues: Issue[];
  boundary_geojson: GeoJsonGeometry | null;
  boundary_converted_from_linestring: boolean;
  summary: { total_rows: number; valid: number; invalid: number; containment: Record<string, number> };
  rows: PreviewRow[];
}

export interface CommitResult {
  import_batch_id: string;
  simulation_area: SimulationArea;
  feature_count: number;
  dataset_assigned: string | null;
}

export interface LonLat {
  lon: number;
  lat: number;
}

export interface Measurement {
  value: number | null;
  unit: string;
  method: string;
  dataset_id: string | null;
  dataset_version: string | null;
  quality_status: DatasetStatus | "NO_DATASET";
  crs_context: Record<string, unknown>;
  uncertainty: Record<string, unknown> | null;
  details: Record<string, unknown>;
  warnings: string[];
}

/** How a layer's objects are drawn (display only). */
export interface LayerStyle {
  color: string;
  fill: "none" | "solid" | "diagonal" | "cross" | "dots" | "grid";
  /** fill opacity 0..1 */
  opacity: number;
  line: "solid" | "dashed";
  width: number;
}

/** Named group of objects in an area (membership: feature.properties.layer_id). */
export interface Layer {
  id: string;
  simulation_area_id: string;
  name: string;
  position: number;
  style: LayerStyle;
  /** an instructor layer (exam material), seen by every device */
  shared: boolean;
  created_at: string;
}

export type LayerScope = "personal" | "shared";
