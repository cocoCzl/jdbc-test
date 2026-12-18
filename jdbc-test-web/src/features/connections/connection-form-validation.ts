import type { Adapter, Connection, DriverSummary } from "@/types/api";

export type ConnectionFormValues = {
  sqlDialect: string;
  name: string;
  executionDatabase: string;
  executionSchema: string;
  databaseType: string;
  adapterId: string;
  jdbcUrl: string;
  username: string;
  description: string;
};

export type ConnectionDraft = {
  form: ConnectionFormValues;
  password: string;
};

export const CONNECTION_FIELD_ELEMENT_IDS: Record<string, string> = {
  name: "connection-name",
  databaseType: "database-type",
  adapterId: "adapter",
  driver: "default-driver",
  jdbcUrl: "jdbc-url",
  password: "password",
  sqlDialect: "sql-dialect",
  executionDatabase: "execution-database",
  executionSchema: "execution-schema",
};

const IDENTIFIER_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,62}$/;

export function validateConnectionDraft({
  saving,
  draft,
  connection,
  selectedAdapter,
  driver,
  emptyPassword,
  savePassword,
  clearSavedPassword,
  databaseRequired,
  schemaRequired,
  conflictingMysqlSchema,
  dialectMismatch,
}: {
  saving: boolean;
  draft: ConnectionDraft;
  connection?: Connection;
  selectedAdapter?: Adapter;
  driver: DriverSummary | null;
  emptyPassword: boolean;
  savePassword: boolean;
  clearSavedPassword: boolean;
  databaseRequired: boolean;
  schemaRequired: boolean;
  conflictingMysqlSchema: boolean;
  dialectMismatch: boolean;
}): Record<string, string> {
  const { form, password } = draft;
  const errors: Record<string, string> = {};
  const required = (key: string, value: string | undefined, label: string) => {
    if (!value?.trim()) errors[key] = `required.${label}`;
  };
  if (saving) required("name", form.name, "ui.name");
  if (!form.databaseType || (form.databaseType !== "compatible" && !selectedAdapter)) {
    errors.databaseType = "connection.selectDatabaseType";
  }
  if (!selectedAdapter && form.databaseType === "compatible") {
    errors.adapterId = "connection.selectCompatibilityAdapter";
  }
  if (!driver || driver.status !== "VALIDATED") {
    errors.driver = "connection.selectDriver";
  }
  required("jdbcUrl", form.jdbcUrl, "ui.jdbcURL");
  if (
    !emptyPassword &&
    !password &&
    !(connection?.hasSavedPassword && !clearSavedPassword) &&
    (!saving || (!connection && savePassword))
  ) {
    errors.password = "required.ui.password";
  }
  if (saving && selectedAdapter) {
    if (databaseRequired) {
      required("executionDatabase", form.executionDatabase, "ui.authorizedTestDatabase");
    }
    if (schemaRequired) {
      required("executionSchema", form.executionSchema, "ui.authorizedTestSchema");
    }
    for (const key of [
      databaseRequired ? "executionDatabase" : null,
      schemaRequired ? "executionSchema" : null,
    ] as const) {
      if (key && form[key] && !IDENTIFIER_PATTERN.test(form[key])) {
        errors[key] = "connection.identifierError";
      }
    }
    if (conflictingMysqlSchema) {
      errors.executionSchema = "connection.mysqlScopeConflict";
    }
  }
  if (saving && dialectMismatch) {
    errors.sqlDialect = "errors.ADAPTER_DIALECT_UNSUPPORTED";
  }
  return errors;
}
