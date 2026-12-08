import { configureStore } from '@reduxjs/toolkit';
import { apiSlice } from '../services/apiSlice';

/**
 * Centralized Enterprise Store.
 */
export const store = configureStore({
  reducer: {
    [apiSlice.reducerPath]: apiSlice.reducer,
  },
  middleware: (getDefaultMiddleware) =>
    getDefaultMiddleware().concat(apiSlice.middleware),
});

// Evict account-scoped query results whenever the authenticated session changes.
export const resetApiCache = () => store.dispatch(apiSlice.util.resetApiState());

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
