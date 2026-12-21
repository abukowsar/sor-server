// Which content plans each subscription plan can open. Free content is open to everyone.
export const PLAN_ACCESS = {
  free: ["free"],
  basic: ["free", "basic"],
  standard: ["free", "basic", "standard"],
  premium: ["free", "basic", "standard", "premium"],
};

export const accessiblePlans = (userPlan) => PLAN_ACCESS[userPlan] || PLAN_ACCESS.free;
