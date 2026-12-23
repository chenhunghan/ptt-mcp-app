/** What went wrong, for programs. The message says it for people. */
export type PttErrorCode =
  | "connection_lost"
  | "no_answer"
  | "unexpected_screen"
  | "wrong_password"
  | "account_locked"
  | "too_many_logins"
  | "too_many_connections"
  | "overloaded"
  | "maintenance"
  | "needs_two_factor"
  | "wrong_two_factor"
  | "account_suspended"
  | "account_incomplete"
  | "mailbox_full"
  | "no_such_board"
  | "no_such_post"
  | "post_deleted"
  | "no_such_user"
  | "no_such_mail"
  | "not_allowed"
  | "too_fast"
  | "invalid_text"
  | "changed_meanwhile"
  | "result_unknown";

export class PttError extends Error {
  readonly code: PttErrorCode;
  /** How long to leave PTT alone, in milliseconds. */
  readonly wait: number | undefined;

  constructor(code: PttErrorCode, message: string, wait?: number) {
    super(message);
    this.name = "PttError";
    this.code = code;
    this.wait = wait;
  }
}

export class ConnectionLost extends PttError {
  constructor(message = "The connection to PTT ended") {
    super("connection_lost", message);
  }
}
