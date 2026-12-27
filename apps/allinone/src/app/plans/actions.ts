"use server";

import { revalidatePath } from "next/cache";
import { deletePlan, PlanError, savePlan, type Plan } from "@/lib/plans";

function change(write: () => void) {
  try {
    write();
  } catch (error) {
    if (error instanceof PlanError) return error.message;
    console.error("年度计划写入失败", error);
    return "操作失败，请稍后重试";
  }
  revalidatePath("/plans");
  revalidatePath("/");
  return "";
}

export async function savePlanAction(plan: Plan) {
  return change(() => savePlan(plan));
}

export async function deletePlanAction(id: number, version: number) {
  return change(() => deletePlan(id, version));
}
