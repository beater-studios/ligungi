export interface UserRef {
  readonly id: string;
  readonly name: string;
}

export interface Opponent {
  readonly name: string;
  readonly user: UserRef | null;
  readonly rating: number | null;
  /** The rating is still provisional (shown with a ?). */
  readonly provisional: boolean;
}
