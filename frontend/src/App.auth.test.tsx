import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import App from "./App";

const authMocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  signUp: vi.fn(),
  signInWithPassword: vi.fn(),
  signInWithOAuth: vi.fn(),
  signOut: vi.fn(),
  resend: vi.fn(),
  resetPasswordForEmail: vi.fn(),
  updateUser: vi.fn(),
  listFactors: vi.fn(),
  callback: undefined as ((event: string, session: unknown) => void) | undefined,
}));

const apiMocks = vi.hoisted(() => ({
  listFiles: vi.fn(),
  listFolders: vi.fn(),
  listShares: vi.fn(),
  getStorageUsage: vi.fn(),
  getHealth: vi.fn(),
}));

vi.mock("./lib/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./lib/api")>();
  return {
    ...actual,
    hasSupabaseConfig: true,
    supabase: {
      auth: {
        getSession: authMocks.getSession,
        signUp: authMocks.signUp,
        signInWithPassword: authMocks.signInWithPassword,
        signInWithOAuth: authMocks.signInWithOAuth,
        signOut: authMocks.signOut,
        resend: authMocks.resend,
        resetPasswordForEmail: authMocks.resetPasswordForEmail,
        updateUser: authMocks.updateUser,
        mfa: { listFactors: authMocks.listFactors },
        onAuthStateChange: (callback: (event: string, session: unknown) => void) => {
          authMocks.callback = callback;
          return { data: { subscription: { unsubscribe: vi.fn() } } };
        },
      },
      from: () => ({
        select: () => ({
          order: () => ({
            limit: async () => ({ data: [], error: null }),
          }),
        }),
      }),
    },
    listFiles: apiMocks.listFiles,
    listFolders: apiMocks.listFolders,
    listShares: apiMocks.listShares,
    getStorageUsage: apiMocks.getStorageUsage,
    getHealth: apiMocks.getHealth,
  };
});

const createdSession = {
  access_token: "mock-access-token",
  user: {
    id: "00000000-0000-4000-8000-000000000001",
    email: "person@example.com",
    email_confirmed_at: "2026-01-01T00:00:00.000Z",
  },
};

async function openSignIn() {
  render(<App />);
  await screen.findByRole("heading", { name: /Your files, easier to find/ });
  await userEvent.setup().click(screen.getAllByRole("button", { name: "Sign In" })[0]);
  await screen.findByRole("heading", { name: "Welcome back" });
}

async function openRegistration() {
  render(<App />);
  await screen.findByRole("heading", { name: /Your files, easier to find/ });
  await userEvent.setup().click(screen.getAllByRole("button", { name: "Get Started Free" })[0]);
  await screen.findByRole("heading", { name: "Create your account" });
}

async function createAccount(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Create an account" }));
  fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "person@example.com" } });
  fireEvent.change(screen.getByLabelText(/Password/), { target: { value: "password123" } });
  await user.click(screen.getByRole("button", { name: /^Create account$/ }));
}

beforeEach(() => {
  vi.useRealTimers();
  vi.clearAllMocks();
  authMocks.callback = undefined;
  authMocks.getSession.mockResolvedValue({ data: { session: null }, error: null });
  authMocks.signOut.mockImplementation(async (options: { scope: string }) => {
    expect(options).toEqual({ scope: "local" });
    authMocks.callback?.("SIGNED_OUT", null);
    return { error: null };
  });
  authMocks.signUp.mockResolvedValue({
    data: { user: createdSession.user, session: null },
    error: null,
  });
  authMocks.signInWithOAuth.mockResolvedValue({ error: null });
  authMocks.resend.mockResolvedValue({ error: null });
  authMocks.listFactors.mockResolvedValue({ data: { all: [], totp: [] }, error: null });
  apiMocks.listFiles.mockResolvedValue({ items: [], nextCursor: null });
  apiMocks.listFolders.mockResolvedValue({ items: [] });
  apiMocks.listShares.mockResolvedValue({ items: [] });
  apiMocks.getStorageUsage.mockResolvedValue({
    file_count: 0,
    storage_bytes: 0,
    storage_limit_bytes: 2 * 1024 * 1024 * 1024,
  });
  apiMocks.getHealth.mockResolvedValue({ status: "ok", aiConfigured: false, redisRateLimit: false });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("Supabase email verification authentication", () => {
  it("starts Google OAuth with account selection and returns to the app root", async () => {
    const user = userEvent.setup();
    await openSignIn();

    await user.click(screen.getByRole("button", { name: "Continue with Google" }));

    expect(authMocks.signInWithOAuth).toHaveBeenCalledWith({
      provider: "google",
      options: {
        redirectTo: `${window.location.origin}/`,
        queryParams: { prompt: "select_account" },
      },
    });
    expect(screen.getByRole("button", { name: "Continue with Google" })).toBeDisabled();
  });

  it("shows a Google OAuth error and allows another attempt", async () => {
    const user = userEvent.setup();
    authMocks.signInWithOAuth.mockResolvedValueOnce({ error: new Error("OAuth provider is not enabled") });
    await openSignIn();

    await user.click(screen.getByRole("button", { name: "Continue with Google" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("OAuth provider is not enabled");
    expect(screen.getByRole("button", { name: "Continue with Google" })).toBeEnabled();
  });

  it("shows the public homepage first and routes its primary actions", async () => {
    const user = userEvent.setup();
    render(<App />);

    expect(await screen.findByRole("heading", { name: /Your files, easier to find/ })).toBeVisible();
    expect(screen.getByText("Sample workspace")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Open Ask My Files assistant" })).not.toBeInTheDocument();

    await user.click(screen.getAllByRole("button", { name: "Get Started Free" })[0]);
    expect(await screen.findByRole("heading", { name: "Create your account" })).toBeVisible();
    expect(screen.queryByRole("button", { name: "Open Ask My Files assistant" })).not.toBeInTheDocument();
  });

  it("opens the floating assistant after sign-in from the public assistant CTA", async () => {
    const user = userEvent.setup();
    authMocks.signInWithPassword.mockImplementation(async () => {
      authMocks.callback?.("SIGNED_IN", createdSession);
      return { data: { user: createdSession.user, session: createdSession }, error: null };
    });

    render(<App />);
    await screen.findByRole("heading", { name: /Your files, easier to find/ });
    await user.click(screen.getByRole("button", { name: "Open Ask My Files" }));

    expect(await screen.findByRole("heading", { name: "Welcome back" })).toBeVisible();
    expect(new URLSearchParams(window.location.search).get("assistant")).toBe("1");
    expect(screen.queryByRole("button", { name: "Open Ask My Files assistant" })).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "person@example.com" } });
    fireEvent.change(screen.getByLabelText(/Password/), { target: { value: "password123" } });
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByLabelText("Ask a question")).toBeVisible();
    expect(screen.getByLabelText("Floating Ask My Files assistant")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Minimize Ask My Files" }));
    await user.click(await screen.findByRole("button", { name: "Restore Ask My Files" }));
    expect(screen.getByLabelText("Floating Ask My Files assistant")).toBeVisible();
  });

  it("only offers native files from a published release", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ status: 404, ok: false }));
    render(<App />);

    await screen.findByRole("heading", { name: /Your files, easier to find/ });
    await user.click(screen.getAllByText("Download App")[0]);
    await user.click(screen.getByRole("button", { name: /Download for Windows/ }));

    expect(await screen.findByText("Coming soon")).toBeVisible();
    expect(screen.queryByRole("link", { name: /Download .*\.exe/i })).not.toBeInTheDocument();
  });

  it("sends one signup request, shows the email, and keeps sign-in closed", async () => {
    const user = userEvent.setup();
    authMocks.signUp.mockImplementation(async () => {
      authMocks.callback?.("SIGNED_IN", createdSession);
      return { data: { user: createdSession.user, session: null }, error: null };
    });

    await openSignIn();
    await createAccount(user);

    expect(authMocks.signUp).toHaveBeenCalledTimes(1);
    expect(authMocks.signUp).toHaveBeenCalledWith({
      email: "person@example.com",
      password: "password123",
      options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
    });
    expect(await screen.findByRole("heading", { name: "Check your email" })).toBeVisible();
    expect(screen.getByText("Check your email to verify your account.")).toBeVisible();
    expect(screen.getByText("We have already sent you a verification email. Please check your inbox.")).toBeVisible();
    expect(screen.getByText("person@example.com")).toBeVisible();
    expect(screen.getByRole("button", { name: "Resend verification email (60s)" })).toBeDisabled();
    expect(authMocks.signOut).not.toHaveBeenCalled();
    expect(screen.queryByText("Your files")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Back to sign in" }));
    expect(screen.getByLabelText("Email address")).toHaveValue("person@example.com");
    expect(screen.getByLabelText(/Password/)).toHaveValue("");
  });

  it("ignores repeated signup clicks while the first request is pending", async () => {
    const user = userEvent.setup();
    let finishSignup: (() => void) | undefined;
    authMocks.signUp.mockImplementation(() => new Promise((resolve) => {
      finishSignup = () => resolve({ data: { user: createdSession.user, session: null }, error: null });
    }));

    await openSignIn();
    await user.click(screen.getByRole("button", { name: "Create an account" }));
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "person@example.com" } });
    fireEvent.change(screen.getByLabelText(/Password/), { target: { value: "password123" } });
    const submit = screen.getByRole("button", { name: /^Create account$/ });
    await user.click(submit);
    await user.click(submit);

    expect(authMocks.signUp).toHaveBeenCalledTimes(1);
    expect(submit).toBeDisabled();
    await act(async () => {
      finishSignup?.();
      await Promise.resolve();
    });
    expect(await screen.findByRole("heading", { name: "Check your email" })).toBeVisible();
  });

  it("does not reveal duplicate-account status", async () => {
    const user = userEvent.setup();
    authMocks.signUp.mockResolvedValue({
      data: { user: { identities: [] }, session: null },
      error: null,
    });

    await openSignIn();
    await createAccount(user);

    expect(await screen.findByRole("heading", { name: "Check your email" })).toBeVisible();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText("person@example.com")).toBeVisible();
  });

  it("resends only after the cooldown and honors a longer server rate limit", async () => {
    await openRegistration();
    vi.useFakeTimers();
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "person@example.com" } });
    fireEvent.change(screen.getByLabelText(/Password/), { target: { value: "password123" } });
    await act(async () => {
      const form = screen.getByRole("button", { name: /^Create account$/ }).closest("form");
      if (form) fireEvent.submit(form);
      await Promise.resolve();
    });

    for (let second = 0; second < 61; second += 1) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
    }
    authMocks.resend.mockResolvedValue({
      error: Object.assign(new Error("Please try again after 90 seconds."), {
        status: 429,
        code: "over_email_send_rate_limit",
      }),
    });
    await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Resend verification email" }));
        await Promise.resolve();
    });

    expect(authMocks.resend).toHaveBeenCalledWith({
      type: "signup",
      email: "person@example.com",
      options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
    });
    expect(screen.getByRole("alert")).toHaveTextContent("Please try again in 90 seconds.");
    expect(screen.getByRole("button", { name: "Resend verification email (90s)" })).toBeDisabled();

    for (let second = 0; second < 91; second += 1) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1000);
      });
    }
    authMocks.resend.mockResolvedValue({ error: null });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Resend verification email" }));
      await Promise.resolve();
    });

    expect(authMocks.resend).toHaveBeenCalledTimes(2);
    expect(screen.getByText("Verification email sent. Check your inbox.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Resend verification email (60s)" })).toBeDisabled();
  });

  it("clears the temporary verified session and returns to sign in", async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, "", "/auth/callback#access_token=temporary&token_type=bearer&type=signup");
    authMocks.getSession.mockResolvedValue({ data: { session: createdSession }, error: null });
    authMocks.signInWithPassword.mockImplementation(async () => {
      authMocks.callback?.("SIGNED_IN", createdSession);
      return { data: { user: createdSession.user, session: createdSession }, error: null };
    });

    render(<App />);

    expect(await screen.findByText("Email verified successfully. Please sign in.")).toBeVisible();
    expect(authMocks.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(screen.getByRole("heading", { name: "Welcome back" })).toBeVisible();
    expect(screen.getByLabelText("Email address")).toHaveValue("person@example.com");
    expect(screen.queryByText("Your files")).not.toBeInTheDocument();
    expect(window.location.pathname).toBe("/");
    expect(window.location.hash).toBe("");

    fireEvent.change(screen.getByLabelText(/Password/), { target: { value: "password123" } });
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    expect(await screen.findByRole("heading", { name: "Your files" })).toBeVisible();
  });

  it("shows a safe error for an expired verification link", async () => {
    window.history.replaceState(null, "", "/auth/callback?error_code=otp_expired");
    render(<App />);

    expect(await screen.findByRole("alert")).toHaveTextContent("Verification link is invalid or expired.");
    expect(authMocks.signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(window.location.pathname).toBe("/");
  });

  it("keeps the user on sign in after a failed password login", async () => {
    const user = userEvent.setup();
    authMocks.signInWithPassword.mockResolvedValue({ error: new Error("Invalid login credentials") });

    await openSignIn();
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "person@example.com" } });
    fireEvent.change(screen.getByLabelText(/Password/), { target: { value: "wrong-password" } });
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(authMocks.signInWithPassword).toHaveBeenCalledWith({
      email: "person@example.com",
      password: "wrong-password",
    });
    expect(await screen.findByRole("alert")).toHaveTextContent("Email or password is incorrect.");
    expect(screen.queryByText("Your files")).not.toBeInTheDocument();
  });

  it("offers verification resend when password sign-in reports an unverified email", async () => {
    const user = userEvent.setup();
    authMocks.signInWithPassword.mockResolvedValue({ error: new Error("Email not confirmed") });

    await openSignIn();
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "person@example.com" } });
    fireEvent.change(screen.getByLabelText(/Password/), { target: { value: "password123" } });
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("heading", { name: "Check your email" })).toBeVisible();
    expect(screen.getByText("person@example.com")).toBeVisible();
    expect(screen.getByRole("button", { name: "Resend verification email" })).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Resend verification email" }));
    expect(authMocks.resend).toHaveBeenCalledWith({
      type: "signup",
      email: "person@example.com",
      options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
    });
  });

  it("reports network failures without opening the dashboard", async () => {
    const user = userEvent.setup();
    const networkError = new Error("Failed to fetch");
    networkError.name = "AuthRetryableFetchError";
    authMocks.signInWithPassword.mockResolvedValue({ error: networkError });

    await openSignIn();
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "person@example.com" } });
    fireEvent.change(screen.getByLabelText(/Password/), { target: { value: "password123" } });
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Network error. Check your connection and try again.");
    expect(screen.queryByText("Your files")).not.toBeInTheDocument();
  });

  it("opens the dashboard only after a successful password login", async () => {
    const user = userEvent.setup();
    authMocks.signInWithPassword.mockImplementation(async () => {
      authMocks.callback?.("SIGNED_IN", createdSession);
      return { data: { user: createdSession.user, session: createdSession }, error: null };
    });

    await openSignIn();
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "person@example.com" } });
    fireEvent.change(screen.getByLabelText(/Password/), { target: { value: "password123" } });
    await user.click(screen.getByRole("button", { name: "Sign in" }));

    expect(authMocks.signInWithPassword).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole("heading", { name: "Your files" })).toBeVisible();
  });

  it("keeps the signed-in home focused on files and folders", async () => {
    const user = userEvent.setup();
    authMocks.getSession.mockResolvedValue({ data: { session: createdSession }, error: null });
    apiMocks.listFolders.mockResolvedValue({
      items: [{
        id: "folder-1",
        name: "Projects",
        color: "amber",
        created_at: "2026-01-01T00:00:00.000Z",
        updated_at: "2026-01-01T00:00:00.000Z",
      }],
    });

    render(<App />);

    expect(await screen.findByRole("heading", { name: "Your files" })).toBeVisible();
    expect(await screen.findByRole("button", { name: "Open folder Projects" })).toBeVisible();
    expect(screen.getByText("Your workspace is ready")).toBeVisible();
    expect(screen.queryByText("System status")).not.toBeInTheDocument();
    expect(screen.queryByText("AI-INDEXED")).not.toBeInTheDocument();
    expect(screen.queryByText("SYSTEM ONLINE")).not.toBeInTheDocument();
    expect(apiMocks.getHealth).not.toHaveBeenCalled();

    await user.click(screen.getByText("New"));
    expect(screen.getAllByRole("button", { name: "Upload files" })).not.toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Open folder Projects" }));
    expect(await screen.findByRole("heading", { name: "My files" })).toBeVisible();
    await waitFor(() => expect(apiMocks.listFiles).toHaveBeenCalledWith(
      createdSession.access_token,
      expect.objectContaining({ folderId: "folder-1" }),
    ));
  });

  it("opens the storage overview from the sidebar and links to Trash", async () => {
    const user = userEvent.setup();
    authMocks.getSession.mockResolvedValue({ data: { session: createdSession }, error: null });
    apiMocks.getStorageUsage.mockResolvedValue({
      file_count: 3,
      storage_bytes: 512 * 1024 * 1024,
      storage_limit_bytes: 2 * 1024 * 1024 * 1024,
      trash_count: 1,
    });

    render(<App />);

    expect(await screen.findByRole("heading", { name: "Your files" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Open storage overview" }));

    expect(await screen.findByRole("dialog", { name: "Storage overview" })).toBeVisible();
    expect(screen.getByText("512 MB")).toBeVisible();
    expect(screen.getByText("1.5 GB")).toBeVisible();
    expect(screen.getByText("2 GB")).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Review Trash" }));
    expect(await screen.findByRole("heading", { name: "Trash" })).toBeVisible();
  });

  it("opens the same real-release download dialog from profile and Settings", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ status: 404, ok: false }));
    authMocks.signInWithPassword.mockImplementation(async () => {
      authMocks.callback?.("SIGNED_IN", createdSession);
      return { data: { user: createdSession.user, session: createdSession }, error: null };
    });

    await openSignIn();
    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "person@example.com" } });
    fireEvent.change(screen.getByLabelText(/Password/), { target: { value: "password123" } });
    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await screen.findByRole("heading", { name: "Your files" });

    await user.click(screen.getByRole("button", { name: "Download Nimbryxa AI" }));
    expect(await screen.findByRole("dialog", { name: "Download Nimbryxa AI" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Close downloads" }));

    await user.click(screen.getAllByRole("button", { name: "Settings" })[0]);
    expect(await screen.findByRole("heading", { name: "App Downloads" })).toBeVisible();
    await user.click(screen.getByRole("button", { name: "View downloads" }));
    expect(await screen.findByRole("dialog", { name: "Download Nimbryxa AI" })).toBeVisible();
  }, 15_000);
});
