export interface Page<T> {
  items: T[];
  page: number;
  size: number;
  totalElements: number;
  totalPages: number;
}
export type DriverStatus = "PENDING_VALIDATION" | "VALIDATED" | "INVALID";
export type RunStatus =
  | "QUEUED"
  | "PREPARING"
  | "PROBING"
  | "RUNNING"
  | "GENERATING_REPORT"
  | "SUCCEEDED"
  | "FAILED"
  | "CANCELLED"
  | "INTERRUPTED";
export type ResultStatus = "PASSED" | "FAILED" | "SKIPPED" | "ABORTED";
export type RunStatusGroup = "ACTIVE" | "ENDED" | "WAITING" | "IN_PROGRESS" | "COMPLETED" | "ABNORMAL" | "CANCELLED";
export type ConnectionTestStatus = "SUCCEEDED" | "FAILED";
export interface Artifact {
  id: string;
  fileName: string;
  size: number;
  sha256: string;
}
export type SqlDialect = "oracle" | "mysql" | "postgresql" | "dm";
export interface DriverSummary {
  defaultSqlDialect?: SqlDialect | null;
  id: string;
  name: string;
  vendor: string;
  version: string;
  status: DriverStatus;
}
export interface DriverPreset {
  code: string;
  nameKey: string;
  vendor: string;
  driverClass: string;
  urlPrefix: string;
}
export interface DataSourceProvider {
  className: string;
  urlProperty?: string;
  userProperty?: string;
  passwordProperty?: string;
}
export interface DataSourceProviders {
  dataSource?: DataSourceProvider | null;
  connectionPoolDataSource?: DataSourceProvider | null;
  xaDataSource?: DataSourceProvider | null;
}
export interface Driver extends DriverSummary {
  dataSources?: DataSourceProviders;
  driverClass: string;
  urlPrefix: string | null;
  sourceType: "BUILTIN" | "UPLOAD" | "MAVEN";
  packageFingerprint: string | null;
  createdAt: string;
  updatedAt: string;
  artifacts: Artifact[];
}
export interface DriverInput {
  defaultSqlDialect?: SqlDialect | "";
  dataSources?: DataSourceProviders;
  name: string;
  vendor: string;
  version: string;
  driverClass?: string;
  urlPrefix?: string;
}
export interface DriverValidation {
  status: DriverStatus;
  driverClass: string;
  majorVersion: number;
  minorVersion: number;
  jdbcCompliant: boolean;
  warnings?: string[];
  loadedArtifact?: {
    fileName: string;
    sha256: string;
    implementationVersion: string | null;
    bundleVersion: string | null;
  } | null;
}
export interface Connection {
  sqlDialect?: SqlDialect | "sqlserver" | null;
  executionDatabase?: string | null;
  executionSchema?: string | null;
  id: string;
  name: string;
  databaseType: string;
  adapterId: string;
  jdbcUrl: string;
  username: string;
  hasSavedPassword: boolean;
  defaultDriver: DriverSummary | null;
  description: string | null;
  lastConnectionTestAt: string | null;
  lastConnectionTestStatus: ConnectionTestStatus | null;
  createdAt: string;
  updatedAt: string;
}
export interface ConnectionInput {
  sqlDialect?: string;
  executionDatabase?: string;
  executionSchema?: string;
  name: string;
  databaseType: string;
  adapterId: string;
  jdbcUrl: string;
  username: string;
  defaultDriverId: string;
  description: string;
  password?: string;
  savePassword?: boolean;
  clearSavedPassword?: boolean;
}
export interface DraftProbe {
  savedConnectionId?: string;
  databaseType: string;
  adapterId: string;
  jdbcUrl: string;
  username: string;
  password?: string;
  driverId: string;
}
export interface Probe {
  currentCatalog?: string | null;
  currentSchema?: string | null;
  targetContainer?: string | null;
  success: boolean;
  databaseProductName: string | null;
  databaseProductVersion: string | null;
  driverName: string | null;
  driverVersion: string | null;
  jdbcMajorVersion: number | null;
  jdbcMinorVersion: number | null;
}
export interface Adapter {
  version?: string;
  revision?: string;
  origin?: "BUILTIN" | "IMPORTED";
  fingerprint?: string | null;
  matchConditions?: Record<string, string>;
  fingerprintScope?: "PACKAGE" | "MANIFEST";
  id: string;
  qualificationNoteKey?: string | null;
  capabilities?: Record<string, boolean>;
  name: string;
  status: string;
  dialect?: string;
  namespaceSelection?: "catalog" | "schema";
  requiresDatabase?: boolean;
  driverClass?: string;
  recommendedMavenCoordinate?: string | null;
  validatedCombinations?: { databaseVersion: string; driverVersion: string }[];
}
export interface CatalogModule {
  id: string;
  name: string;
  description: string | null;
  scenarioCount: number;
  coreScenarioCount: number;
}
export interface CatalogScenario {
  id: string;
  moduleId: string;
  displayName: string;
  profile: string;
  category?: "STANDARD_JDBC" | "VENDOR_EXTENSION";
  applicableAdapters?: string[];
  jdbcVersion?: string;
  executionPrerequisites?: string[];
  requiredCapabilities?: string[];
}
export interface Catalog {
  catalogVersion?: string;
  profiles: { id: string; name: string; scenarioCount: number }[];
  modules: CatalogModule[];
  scenarios: CatalogScenario[];
  totalScenarioCount: number;
}
export interface ExecutionAccounting {
  selected: number; started: number; completed: number; passed: number; failed: number;
  skipped: number; aborted: number; pending: number; running: number; notRun: number; incomplete: number;
  scenarios: { scenarioId: string; moduleId: string; state: string; startedAt: string | null; finishedAt: string | null }[];
}
export interface CleanupEvidence {
  status: "SUCCESS" | "FAILED" | "UNKNOWN" | "NOT_EXECUTED";
  attempted?: number;
  confirmedDeleted?: number;
  retainedObjects?: Record<string, unknown>[];
}
export interface Run {
  eventSequence?: number;
  name?: string | null;
  executionOutcome?: "WAITING" | "IN_PROGRESS" | "COMPLETED" | "ABNORMAL" | "CANCELLED";
  historicalOutcome?: boolean;
  workerArtifactSha256?: string | null;
  workerExitCode?: number | null;
  workerFinalEvent?: Record<string, unknown> | null;
  workerTerminationReason?: string | null;
  workerReportValidated?: boolean;
  sqlDialect?: string | null;
  sqlPackage?: { manifest: string; fingerprint: string } | null;
  adapterSnapshot?: Adapter | null;
  selectionSnapshot?: {
    catalogVersion?: string;
    catalogCount?: number;
    includeScenarios?: string[];
    excludeScenarios?: string[];
    userExcluded?: string[];
    budgetMs?: number;
    caseTimeoutMs?: number;
  };
  contractSummary?: Record<string, number> | null;
  cleanupEvidence?: CleanupEvidence;
  accounting?: ExecutionAccounting | null;
  executionScope?: { database?: string | null; schema?: string | null } | null;
  executionIssues?: Record<string, unknown>[];
  id: string;
  status: RunStatus;
  profile: string;
  connection: {
    id?: string | null;
    name: string;
    databaseType: string;
    adapterId: string;
    jdbcUrl: string;
  };
  driver: {
    id: string;
    name: string;
    vendor: string;
    version: string;
    driverClass: string;
    packageFingerprint: string | null;
  };
  selectedModules: string[];
  totalCases: number;
  completedCases: number;
  passed: number;
  failed: number;
  skipped: number;
  currentModule: string | null;
  currentTestCase: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  durationMs: number | null;
  failureReason: string | null;
}
export interface CreateRun {
  name?: string;
  expectedAdapterFingerprint?: string;
  connectionId: string;
  driverId: string;
  profile: "CORE" | "FULL" | "CUSTOM";
  modules: string[];
  includeScenarios?: string[];
  excludeScenarios?: string[];
  catalogVersion?: string;
  budgetSeconds?: number;
  destructiveConsent: boolean;
  password?: string;
}
export interface CaseResult {
  executionEvidence?: { testDomain?: string; variant?: string; steps?: { id: string; phase: string; sql?: string; expected?: unknown; actual?: unknown; status: string; failure?: unknown }[]; cleanupSteps?: unknown[]; conclusion?: string; requirementScope?: "SUITE"; contractConforms?: boolean; phase?: string; contractInvoked?: boolean; declaredCapabilities?: Record<string, boolean>; observations?: Record<string, string>; sqlState?: string; vendorCode?: number };
  id: string;
  scenarioId: string;
  moduleId: string;
  displayName: string;
  status: ResultStatus;
  durationMs: number | null;
  message: string | null;
  stackTrace: string | null;
  startedAt: string | null;
  finishedAt: string | null;
}
export interface RunReport {
  summary: Run;
  failures: CaseResult[];
}
export type RunComparisonChangeType =
  | "NEW_FAILURE"
  | "STILL_FAILING"
  | "FIXED"
  | "CHANGED"
  | "ADDED"
  | "REMOVED"
  | "UNCHANGED";
export interface RunComparisonEnvironment {
  sameConnection: boolean;
  sameAdapter: boolean;
  sameDialect: boolean;
  sameDriver: boolean;
  sameDriverVersion: boolean;
  sameProfile: boolean;
  sameSelection: boolean;
}
export interface RunComparisonSummary {
  totalScenarios: number;
  newFailures: number;
  fixed: number;
  stillFailing: number;
  changed: number;
  added: number;
  removed: number;
  unchanged: number;
  baselinePassed: number;
  candidatePassed: number;
  passedDelta: number;
  baselineDurationMs: number | null;
  candidateDurationMs: number | null;
  durationDeltaMs: number | null;
}
export interface RunComparisonCaseDiff {
  scenarioId: string;
  moduleId: string;
  displayName: string;
  changeType: RunComparisonChangeType;
  baselineStatus: ResultStatus | null;
  candidateStatus: ResultStatus | null;
  baselineConclusion: string | null;
  candidateConclusion: string | null;
  baselineDurationMs: number | null;
  candidateDurationMs: number | null;
  baselineMessage: string | null;
  candidateMessage: string | null;
}
export interface RunComparison {
  baseline: Run;
  candidate: Run;
  environment: RunComparisonEnvironment;
  summary: RunComparisonSummary;
  items: RunComparisonCaseDiff[];
}
export interface PageParams {
  page?: number;
  size?: number;
  sort?: string;
  q?: string;
}
export interface ConnectionParams extends PageParams {
  adapterId?: string;
}
export interface RunParams extends PageParams {
  status?: RunStatus;
  statusGroup?: RunStatusGroup;
}
export interface ResultParams extends PageParams {
  status?: ResultStatus;
  moduleId?: string;
}
