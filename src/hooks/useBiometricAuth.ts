import { useState, useCallback } from 'react';

// Fail closed until a platform biometric provider is configured and verified.
export const useBiometricAuth = () => {
    const [isAuthenticating, setIsAuthenticating] = useState(false);

    const authenticate = useCallback(async (
        _promptMessage: string = 'Authenticate to continue',
        _fallbackLabel: string = 'Use Passcode'
    ): Promise<boolean> => {
        setIsAuthenticating(false);
        return false;
    }, []);

    return {
        authenticate,
        isAuthenticating
    };
};
