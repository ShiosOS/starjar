import type { Household } from "../../domain/household/household";

export interface HouseholdRepository {
  get(): Household | null;
  save(household: Household): void;
}

export interface HouseholdUnitOfWork {
  run<T>(work: (repository: HouseholdRepository) => T): T;
}
