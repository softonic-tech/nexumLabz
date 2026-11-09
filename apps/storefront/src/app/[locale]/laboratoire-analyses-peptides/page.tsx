import { labAnalysisRoute } from "@/components/lab-analysis-view";

const route = labAnalysisRoute("fr");

export const generateMetadata = route.generateMetadata;
export default route.Page;
