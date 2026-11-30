import { installClientErrorHandlers } from '@/lib/clientErrors';

// Runs before the app becomes interactive: report uncaught browser errors
// and unhandled promise rejections to the server log.
installClientErrorHandlers();
