"use client";

/**
 * Reproduction for Privy SIWE flow:
 * 1. Connect wallet A
 * 2. Login with SIWE (wallet A)
 * 3. Logout & Disconnect
 * 4. Connect wallet B
 * 5. Login with SIWE (wallet B)
 *
 * NEW: Auto-reconnect feature
 * When wallet address changes in MetaMask while authenticated,
 * automatically logout and prompt for new SIWE login.
 */

import { useState, useEffect, useRef, useCallback } from "react";
import {
  useConnectWallet,
  useLoginWithSiwe,
  usePrivy,
  useWallets,
} from "@privy-io/react-auth";
import { useAccount } from "wagmi";

export default function Home() {
  const [logs, setLogs] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [currentStep, setCurrentStep] = useState(1);
  const [autoReconnectEnabled, setAutoReconnectEnabled] = useState(true);
  const [pendingSiweLogin, setPendingSiweLogin] = useState(false);

  // Privy hooks
  const { authenticated, ready, user, logout } = usePrivy();
  const { connectWallet } = useConnectWallet();
  const { generateSiweMessage, loginWithSiwe } = useLoginWithSiwe();
  const { wallets } = useWallets();

  // Wagmi hook to detect account changes
  const { address: wagmiAddress } = useAccount();

  // Track the last authenticated address to detect changes
  const lastAuthenticatedAddressRef = useRef<string | null>(null);

  // Get external wallet (not embedded)
  const externalWallet = wallets.find((w) => w.walletClientType !== "privy");
  const address = externalWallet?.address;

  const log = useCallback((msg: string) => {
    const time = new Date().toISOString().split("T")[1].split(".")[0];
    setLogs((prev) => [...prev, `[${time}] ${msg}`]);
    console.log(`[${time}] ${msg}`);
  }, []);

  const clearLogs = () => {
    setLogs([]);
    setError(null);
  };

  // ============================================
  // AUTO-RECONNECT: Detect wallet address changes
  // ============================================
  // When authenticated, track the current address.
  // If the wagmi address changes (user switches account in MetaMask),
  // automatically logout and trigger new SIWE login.
  useEffect(() => {
    // Update the tracked address when user authenticates
    if (authenticated && address) {
      lastAuthenticatedAddressRef.current = address;
    }
  }, [authenticated, address]);

  useEffect(() => {
    if (!autoReconnectEnabled || !ready) return;

    const handleAddressChange = async () => {
      // Only trigger if:
      // 1. User was authenticated
      // 2. We have a new wagmi address
      // 3. The new address is different from the authenticated address
      const lastAddress = lastAuthenticatedAddressRef.current;

      if (
        authenticated &&
        wagmiAddress &&
        lastAddress &&
        wagmiAddress.toLowerCase() !== lastAddress.toLowerCase()
      ) {
        log("🔄 AUTO-RECONNECT: Wallet address changed!");
        log(`   Previous: ${lastAddress.slice(0, 8)}...`);
        log(`   New: ${wagmiAddress.slice(0, 8)}...`);
        log("   Logging out from Privy...");

        setIsLoading(true);
        setError(null);

        try {
          // Clear the tracked address before logout
          lastAuthenticatedAddressRef.current = null;

          // Logout from Privy
          await logout();
          log("   Logout complete");

          // Trigger SIWE login with new wallet
          setPendingSiweLogin(true);
        } catch (e) {
          const errorMessage = e instanceof Error ? e.message : String(e);
          log(`   ❌ Auto-logout failed: ${errorMessage}`);
          setError(errorMessage);
          setIsLoading(false);
        }
      }
    };

    handleAddressChange();
  }, [wagmiAddress, authenticated, ready, autoReconnectEnabled, logout, log]);

  // Handle pending SIWE login after logout
  const isPerformingSiweLoginRef = useRef(false);

  useEffect(() => {
    if (!pendingSiweLogin || !ready || authenticated) return;
    
    // Prevent multiple executions
    if (isPerformingSiweLoginRef.current) return;

    // Find the current external wallet
    const currentWallet = wallets.find((w) => w.walletClientType !== "privy");
    if (!currentWallet) {
      // Wallet not available yet, wait for it
      return;
    }

    const performSiweLogin = async () => {
      // Double-check to prevent race conditions
      if (isPerformingSiweLoginRef.current) return;
      isPerformingSiweLoginRef.current = true;
      
      // Clear pending flag immediately to prevent re-triggers
      setPendingSiweLogin(false);

      log("   Starting SIWE login with new wallet...");
      log(`   Address: ${currentWallet.address.slice(0, 8)}...`);

      try {
        const chainId = 1;
        const message = await generateSiweMessage({
          address: currentWallet.address,
          chainId: `eip155:${chainId}` as `eip155:${number}`,
        });

        const provider = await currentWallet.getEthereumProvider();
        const signature = await provider.request({
          method: "personal_sign",
          params: [message, currentWallet.address],
        });

        await loginWithSiwe({ message, signature: signature as string });
        log("   ✅ AUTO-RECONNECT: SIWE login successful!");

        // Update the tracked address
        lastAuthenticatedAddressRef.current = currentWallet.address;
      } catch (e) {
        const errorMessage = e instanceof Error ? e.message : String(e);
        log(`   ❌ Auto SIWE login failed: ${errorMessage}`);
        setError(errorMessage);
      } finally {
        setIsLoading(false);
        isPerformingSiweLoginRef.current = false;
      }
    };

    performSiweLogin();
  }, [pendingSiweLogin, ready, authenticated, wallets, generateSiweMessage, loginWithSiwe, log]);

  // Step 1 & 4: Connect wallet via Privy modal
  const handleConnect = async () => {
    try {
      setError(null);
      log(`--- Step ${currentStep}: Connecting Wallet ---`);
      log("Opening wallet connect modal...");
      connectWallet();
    } catch (e: unknown) {
      const errorMessage = e instanceof Error ? e.message : String(e);
      log(`Connect failed: ${errorMessage}`);
      setError(errorMessage);
    }
  };

  // Step 2 & 5: Login with SIWE
  const handleLoginSiwe = async () => {
    if (!address || !externalWallet) {
      setError("No external wallet connected - connect wallet first");
      return;
    }

    setIsLoading(true);
    setError(null);

    try {
      log(`--- Step ${currentStep}: Starting SIWE Login ---`);
      log(`Address: ${address}`);
      log(`Wallet type: ${externalWallet.walletClientType}`);
      log(`Privy ready: ${ready}`);
      log(`Privy authenticated: ${authenticated}`);
      log(`Total wallets: ${wallets.length}`);

      log("Generating SIWE message...");
      const chainId = 1;
      const message = await generateSiweMessage({
        address,
        chainId: `eip155:${chainId}` as `eip155:${number}`,
      });
      log(`Message generated (chainId: eip155:${chainId})`);
      log(`Message: ${message}`);

      log(`Signed by: ${address}`);

      log("Requesting signature from wallet...");
      const provider = await externalWallet.getEthereumProvider();
      const signature = await provider.request({
        method: "personal_sign",
        params: [message, address],
      });
      log("Signature obtained");

      log("Calling loginWithSiwe()...");
      await loginWithSiwe({ message, signature: signature as string });
      log("✅ SUCCESS: loginWithSiwe completed!");

      // Advance to next step
      if (currentStep === 2) {
        setCurrentStep(3);
      } else if (currentStep === 5) {
        log("🎉 Full flow completed successfully!");
      }
    } catch (e: unknown) {
      const errorMessage = e instanceof Error ? e.message : String(e);
      log(`❌ FAILED: ${errorMessage}`);
      setError(errorMessage);
    } finally {
      setIsLoading(false);
    }
  };

  // Step 3: Logout and Disconnect
  const handleLogoutDisconnect = async () => {
    setIsLoading(true);
    setError(null);

    try {
      log("--- Step 3: Logout & Disconnect ---");
      log(`Before logout: authenticated = ${authenticated}`);
      log(`Before logout: wallets = ${wallets.length}`);

      // Disconnect all wallets first
      if (wallets.length > 0) {
        log("Disconnecting all wallets...");
        for (const wallet of wallets) {
          try {
            await wallet.disconnect();
            log(
              `Disconnected: ${wallet.address.slice(0, 8)}... (${wallet.walletClientType})`,
            );
          } catch (e) {
            log(`Failed to disconnect ${wallet.address.slice(0, 8)}...: ${e}`);
          }
        }
      }

      // Then logout from Privy
      log("Calling logout()...");
      await logout();
      log("logout() completed");

      // Small delay to ensure state is fully cleared
      await new Promise((resolve) => setTimeout(resolve, 500));

      log("✅ Logout & Disconnect complete");
      log("Ready to connect a different wallet");
      setCurrentStep(4);
    } catch (e: unknown) {
      const errorMessage = e instanceof Error ? e.message : String(e);
      log(`Logout failed: ${errorMessage}`);
      setError(errorMessage);
    } finally {
      setIsLoading(false);
    }
  };

  // Reset to start over
  const handleReset = async () => {
    setIsLoading(true);
    try {
      if (authenticated) {
        await logout();
      }
      for (const wallet of wallets) {
        try {
          await wallet.disconnect();
        } catch {
          // ignore
        }
      }
    } catch {
      // ignore
    }
    clearLogs();
    setCurrentStep(1);
    setIsLoading(false);
    log("Reset complete - ready to start fresh");
  };

  const linkedWallets =
    user?.linkedAccounts
      ?.filter((a) => a.type === "wallet" && "address" in a)
      .map((a) => (a as { address: string }).address) ?? [];

  // Update current step based on state
  const getActiveStep = () => {
    if (!address && !authenticated && currentStep < 4) return 1;
    if (address && !authenticated && currentStep < 3) return 2;
    if (authenticated && currentStep === 2) return 3;
    if (!address && !authenticated && currentStep >= 3) return 4;
    if (address && !authenticated && currentStep >= 4) return 5;
    return currentStep;
  };

  const activeStep = getActiveStep();

  return (
    <div className="max-w-4xl mx-auto p-5 min-h-screen bg-gray-50">
      <h1 className="text-2xl font-bold mb-2">Privy SIWE Flow Test</h1>
      <p className="text-gray-600 mb-5">
        Test: Connect → SIWE Login → Logout/Disconnect → Connect Different
        Wallet → SIWE Login
      </p>

      {/* Auto-Reconnect Toggle */}
      <div className="bg-purple-50 p-4 rounded-lg mb-5 border border-purple-200 shadow-sm">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-semibold text-purple-900">
              Auto-Reconnect on Wallet Change
            </h3>
            <p className="text-sm text-purple-700 mt-1">
              When enabled, switching accounts in MetaMask will automatically
              logout and re-authenticate with SIWE using the new wallet.
            </p>
          </div>
          <button
            onClick={() => setAutoReconnectEnabled(!autoReconnectEnabled)}
            className={`px-4 py-2 rounded-lg font-medium transition-all ${
              autoReconnectEnabled
                ? "bg-purple-500 text-white hover:bg-purple-600"
                : "bg-gray-200 text-gray-700 hover:bg-gray-300"
            }`}
          >
            {autoReconnectEnabled ? "Enabled" : "Disabled"}
          </button>
        </div>
        {pendingSiweLogin && (
          <div className="mt-3 text-sm text-purple-700 flex items-center gap-2">
            <div className="animate-spin h-4 w-4 border-2 border-purple-500 border-t-transparent rounded-full" />
            Signing in with new wallet...
          </div>
        )}
      </div>

      {/* Current State */}
      <div className="bg-white p-4 rounded-lg mb-5 border border-gray-200 shadow-sm">
        <h3 className="font-semibold mb-3 text-gray-900">Current State</h3>
        <div className="text-sm leading-relaxed space-y-2">
          <div className="grid grid-cols-2 gap-4">
            <div className="flex justify-between items-center bg-gray-50 px-3 py-2 rounded">
              <span className="text-gray-600">Privy Ready:</span>
              <span className="font-semibold text-gray-900">{String(ready)}</span>
            </div>
            <div className="flex justify-between items-center bg-gray-50 px-3 py-2 rounded">
              <span className="text-gray-600">Authenticated:</span>
              <span className={`font-semibold ${authenticated ? "text-green-600" : "text-red-600"}`}>
                {String(authenticated)}
              </span>
            </div>
          </div>
          
          <div className="flex justify-between items-center bg-blue-50 px-3 py-2 rounded">
            <span className="text-gray-700 font-medium">Privy User ID:</span>
            <span className={`font-mono text-xs ${user?.id ? "text-blue-700" : "text-gray-400"}`}>
              {user?.id || "not logged in"}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="flex justify-between items-center bg-gray-50 px-3 py-2 rounded">
              <span className="text-gray-600">Total Wallets:</span>
              <span className="font-semibold text-gray-900">{wallets.length}</span>
            </div>
            <div className="flex justify-between items-center bg-gray-50 px-3 py-2 rounded">
              <span className="text-gray-600">External Wallet:</span>
              <span className="font-mono text-xs text-gray-900">
                {address ? `${address.slice(0, 6)}...${address.slice(-4)}` : "none"}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="flex justify-between items-center bg-blue-50 px-3 py-2 rounded">
              <span className="text-gray-600">Wagmi Address:</span>
              <span className="font-mono text-xs text-blue-700">
                {wagmiAddress ? `${wagmiAddress.slice(0, 6)}...${wagmiAddress.slice(-4)}` : "none"}
              </span>
            </div>
            <div className="flex justify-between items-center bg-purple-50 px-3 py-2 rounded">
              <span className="text-gray-600">Tracked Auth:</span>
              <span className="font-mono text-xs text-purple-700">
                {lastAuthenticatedAddressRef.current
                  ? `${lastAuthenticatedAddressRef.current.slice(0, 6)}...${lastAuthenticatedAddressRef.current.slice(-4)}`
                  : "none"}
              </span>
            </div>
          </div>

          <div className="flex justify-between items-center bg-gray-50 px-3 py-2 rounded">
            <span className="text-gray-600">Linked Wallets:</span>
            <span className="font-mono text-xs text-gray-900">
              {linkedWallets.length > 0
                ? linkedWallets.map((w) => `${w.slice(0, 6)}...${w.slice(-4)}`).join(", ")
                : "none"}
            </span>
          </div>
        </div>
      </div>

      {/* Steps Flow */}
      <div className="bg-white p-4 rounded-lg mb-5 border border-gray-200 shadow-sm">
        <h3 className="font-semibold mb-4">Test Flow</h3>
        <div className="flex items-center justify-between mb-6">
          {[1, 2, 3, 4, 5].map((step) => (
            <div key={step} className="flex items-center">
              <div
                className={`w-10 h-10 rounded-full flex items-center justify-center font-bold text-sm
                  ${
                    activeStep === step
                      ? "bg-blue-500 text-white ring-4 ring-blue-200"
                      : activeStep > step
                        ? "bg-green-500 text-white"
                        : "bg-gray-200 text-gray-500"
                  }`}
              >
                {activeStep > step ? "✓" : step}
              </div>
              {step < 5 && (
                <div
                  className={`w-12 h-1 mx-1 ${activeStep > step ? "bg-green-500" : "bg-gray-200"}`}
                />
              )}
            </div>
          ))}
        </div>
        <div className="grid grid-cols-5 gap-2 text-xs text-center text-gray-600">
          <div>Connect A</div>
          <div>SIWE A</div>
          <div>Logout</div>
          <div>Connect B</div>
          <div>SIWE B</div>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-5">
        <button
          onClick={handleConnect}
          disabled={isLoading || authenticated}
          className={`px-4 py-3 rounded-lg font-medium transition-all
            ${
              activeStep === 1 || activeStep === 4
                ? "bg-blue-500 hover:bg-blue-600 text-white ring-2 ring-blue-300"
                : "bg-blue-100 text-blue-700 hover:bg-blue-200"
            }
            disabled:opacity-50 disabled:cursor-not-allowed`}
        >
          {activeStep === 4 ? "4. Connect Wallet B" : "1. Connect Wallet"}
        </button>

        <button
          onClick={handleLoginSiwe}
          disabled={isLoading || !address || authenticated}
          className={`px-4 py-3 rounded-lg font-medium transition-all
            ${
              activeStep === 2 || activeStep === 5
                ? "bg-green-500 hover:bg-green-600 text-white ring-2 ring-green-300"
                : "bg-green-100 text-green-700 hover:bg-green-200"
            }
            disabled:opacity-50 disabled:cursor-not-allowed`}
        >
          {activeStep === 5 ? "5. SIWE Login B" : "2. SIWE Login"}
        </button>

        <button
          onClick={handleLogoutDisconnect}
          disabled={isLoading || !authenticated}
          className={`px-4 py-3 rounded-lg font-medium transition-all
            ${
              activeStep === 3
                ? "bg-orange-500 hover:bg-orange-600 text-white ring-2 ring-orange-300"
                : "bg-orange-100 text-orange-700 hover:bg-orange-200"
            }
            disabled:opacity-50 disabled:cursor-not-allowed`}
        >
          3. Logout & Disconnect
        </button>

        <button
          onClick={handleReset}
          disabled={isLoading}
          className="bg-gray-500 hover:bg-gray-600 text-white px-4 py-3 rounded-lg font-medium disabled:opacity-50"
        >
          Reset
        </button>
      </div>

      {/* Loading indicator */}
      {isLoading && (
        <div className="bg-blue-50 border border-blue-300 p-4 rounded-lg mb-5 flex items-center gap-3">
          <div className="animate-spin h-5 w-5 border-2 border-blue-500 border-t-transparent rounded-full" />
          <b className="text-blue-700">Processing...</b>
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="bg-red-50 border border-red-300 p-4 rounded-lg mb-5">
          <b className="text-red-700">Error:</b>
          <pre className="mt-1 text-red-700 whitespace-pre-wrap text-sm">
            {error}
          </pre>
        </div>
      )}

      {/* Logs */}
      <div>
        <div className="flex justify-between items-center mb-3">
          <h3 className="font-semibold">Logs</h3>
          <button
            onClick={clearLogs}
            className="text-sm text-gray-500 hover:text-gray-700"
          >
            Clear
          </button>
        </div>
        <div className="bg-gray-900 text-teal-400 p-4 rounded-lg font-mono text-xs max-h-80 overflow-auto leading-relaxed">
          {logs.length === 0 ? (
            <span className="text-gray-500">Click buttons to see logs...</span>
          ) : (
            logs.map((l, i) => (
              <div
                key={i}
                className={
                  l.includes("❌")
                    ? "text-red-400"
                    : l.includes("✅") || l.includes("🎉")
                      ? "text-green-400"
                      : ""
                }
              >
                {l}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
