"use client";

import { useParams } from "next/navigation";
import PlacementEditor from "@/features/modparts/PlacementEditor";

export default function PlacementPage() {
  const params = useParams<{ id: string }>();
  return <PlacementEditor key={params.id} partId={params.id} />;
}
