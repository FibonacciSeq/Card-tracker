import { useState, type FormEvent } from "react";
import { useCreateStaff, useSettings, useTeam, useUpdateStaff } from "../../api/queries";
import type { StaffUser, StaffUserUpdate } from "../../api/types";
import { useAuth } from "../../auth/context";
import { ErrorNote } from "../../components/Notice";
import { PasswordInput } from "../../components/PasswordInput";
import { Toast } from "../../components/Toast";
import { useLocale } from "../../state/localeContext";
import { useToast } from "../../state/useToast";

type Role = "staff" | "owner";

export function TeamTopic() {
  const { t } = useLocale();
  const { session } = useAuth();
  const isOwner = session?.me.role === "owner";
  const { data, error } = useTeam(isOwner);
  const { toast, say } = useToast();
  const [adding, setAdding] = useState(false);

  return (
    <div className="form" data-testid="team">
      <header className="heading">
        <div>
          <h2>{t("Team")}</h2>
          <p>
            {isOwner
              ? t("Give everyone their own sign-in, so nobody shares your password.")
              : t("Only the owner can manage the team.")}
          </p>
        </div>
        {isOwner && !adding ? (
          <button type="button" className="btn btn--primary" onClick={() => setAdding(true)} data-testid="member-add">
            {t("Add a person")}
          </button>
        ) : null}
      </header>
      {adding ? (
        <AddPerson
          onClose={() => setAdding(false)}
          onAdded={(person) => {
            setAdding(false);
            say(t("{email} can sign in now.", { email: person.email }));
          }}
        />
      ) : null}
      <ErrorNote error={error} />
      <ul className="people" aria-label={t("People with access")}>
        {data?.map((person) => (
          <Person key={person.id} person={person} isSelf={person.id === session?.me.id} say={say} />
        ))}
      </ul>
      <Toast toast={toast} />
    </div>
  );
}

function AddPerson({ onClose, onAdded }: { onClose: () => void; onAdded: (person: StaffUser) => void }) {
  const { t } = useLocale();
  const create = useCreateStaff();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("staff");

  function submit(event: FormEvent) {
    event.preventDefault();
    create.mutate(
      { email: email.trim(), display_name: name.trim() || null, password, role },
      { onSuccess: onAdded },
    );
  }

  return (
    <form className="form quiet-box" onSubmit={submit}>
      <div className="fields">
        <div className="field">
          <label htmlFor="member-name">{t("Name")}</label>
          <input
            id="member-name"
            value={name}
            autoFocus
            onChange={(event) => setName(event.target.value)}
            data-testid="member-name"
          />
        </div>
        <div className="field">
          <label htmlFor="member-email">{t("Email")}</label>
          <input
            id="member-email"
            type="email"
            required
            autoComplete="off"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            data-testid="member-email"
          />
        </div>
        <div className="field">
          <label htmlFor="member-role">{t("Can do")}</label>
          <select id="member-role" value={role} onChange={(event) => setRole(event.target.value as Role)}>
            <option value="staff">{t("Holds, orders and stock")}</option>
            <option value="owner">{t("Everything, like the owner")}</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="member-password">{t("First password")}</label>
          <PasswordInput
            id="member-password"
            required
            minLength={10}
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            data-testid="member-password"
          />
          <small className="hint">{t("At least 10 characters. Tell it to them in person.")}</small>
        </div>
      </div>
      <ErrorNote error={create.error} />
      <div className="row">
        <button type="submit" className="btn btn--primary" disabled={create.isPending} data-testid="member-submit">
          {t("Add to the team")}
        </button>
        <button type="button" className="btn btn--plain" onClick={onClose}>
          {t("Cancel")}
        </button>
      </div>
    </form>
  );
}

function Person({ person, isSelf, say }: { person: StaffUser; isSelf: boolean; say: (text: string) => void }) {
  const { t } = useLocale();
  const { signIn } = useAuth();
  const { data: shop } = useSettings();
  const update = useUpdateStaff();
  const [resetting, setResetting] = useState(false);
  const [password, setPassword] = useState("");
  const name = person.display_name || person.email;
  const owner = person.role === "owner";

  function save(patch: StaffUserUpdate) {
    const { password: next } = patch;
    const signInAgain = isSelf && next && shop ? () => signIn(shop.slug, person.email, next) : undefined;
    update.mutate(
      { id: person.id, patch, signInAgain },
      {
        onSuccess: () => {
          say(t("{name} is saved.", { name }));
          setResetting(false);
          setPassword("");
        },
      },
    );
  }

  return (
    <li data-testid="team-member">
      <div className="grow">
        <strong>{isSelf ? t("{name} (you)", { name }) : name}</strong>
        <p className="muted small">
          {[
            person.display_name ? person.email : "",
            owner ? t("Owner") : t("Staff"),
            person.is_active ? "" : t("Can’t sign in"),
          ]
            .filter(Boolean)
            .join(", ")}
        </p>
      </div>
      <div className="row">
        <button
          type="button"
          className="btn"
          disabled={update.isPending}
          onClick={() => save({ role: owner ? "staff" : "owner" })}
        >
          {owner ? t("Make staff") : t("Make owner")}
        </button>
        <button type="button" className="btn" aria-expanded={resetting} onClick={() => setResetting(!resetting)}>
          {t("New password")}
        </button>
        {isSelf && person.is_active ? null : (
          <button
            type="button"
            className="btn"
            disabled={update.isPending}
            onClick={() => save({ is_active: !person.is_active })}
          >
            {person.is_active ? t("Turn off access") : t("Turn on access")}
          </button>
        )}
      </div>
      {resetting ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            save({ password });
          }}
        >
          <div className="field grow">
            <label htmlFor={`password-${person.id}`}>{t("New password for {name}", { name })}</label>
            <PasswordInput
              id={`password-${person.id}`}
              minLength={10}
              required
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <small className="hint">
              {isSelf
                ? t("Your other devices have to sign in again.")
                : t("They have to sign in again with it. Tell it to them in person.")}
            </small>
          </div>
          <button type="submit" className="btn btn--primary" disabled={update.isPending}>
            {t("Save password")}
          </button>
        </form>
      ) : null}
      <ErrorNote error={update.error} />
    </li>
  );
}
