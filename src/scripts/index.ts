/**
 * The main source file. Does only include {@link MainController}, which does the actual work.
 */

import * as internal from "./internal"

// @ts-ignore
window.mainController = internal.MainController.instance
// all modules, for the automated tests and for debugging in the console
// @ts-ignore
window.ctd = internal
