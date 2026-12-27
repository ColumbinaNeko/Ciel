import { registerTool } from "../base";
import { t } from "../../i18n/core";
import { MapCheckPanel } from "./MapCheckPanel";

export const mapCheckTool = { id: "map_check", title: t("nav.mapCheck"), panel: MapCheckPanel };
export function registerMapCheckTool(): void { registerTool(mapCheckTool); }
export { MapCheckPanel } from "./MapCheckPanel";
