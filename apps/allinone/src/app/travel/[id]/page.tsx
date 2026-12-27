import { notFound } from "next/navigation";

import { getAmapKey, getTravelDB, getTrip } from "@/lib/travel/db";

import { TravelClient } from "../travel-client";

export const dynamic = "force-dynamic";

export default async function TripPage({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ created?: string }>;
}) {
  const { id } = await params;
  const tripId = Number(id);
  if (!Number.isInteger(tripId) || tripId <= 0) notFound();
  const trip = getTrip(getTravelDB(), tripId);
  if (!trip) notFound();
  return <TravelClient key={trip.id} created={(await searchParams).created === "1"} trip={trip} searchConfigured={getAmapKey(getTravelDB()).trim() !== ""} />;
}
