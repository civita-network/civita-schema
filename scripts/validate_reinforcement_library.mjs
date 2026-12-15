import { verifyFigures } from "./reinforcement_figure_integrity.mjs";
import { readReinforcementLibrary, validateReinforcementLibrary } from "./reinforcement_library_validation.mjs";

try {
  const { valid, errors } = validateReinforcementLibrary(readReinforcementLibrary());
  for (const error of errors) console.error(error.path + ": " + error.message);
  if (valid) verifyFigures();
  if (valid) console.log("Reinforcement library structure, consistency and figure references passed.");
  else process.exitCode = 1;
} catch (error) {
  console.error("Reinforcement library validation failed: " + error.message);
  process.exitCode = 1;
}
