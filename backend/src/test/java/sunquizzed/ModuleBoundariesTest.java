package sunquizzed;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.io.UncheckedIOException;
import java.lang.classfile.ClassFile;
import java.lang.classfile.constantpool.PoolEntry;
import java.lang.classfile.constantpool.StringEntry;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Pattern;

import org.junit.jupiter.api.Test;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;

import com.tngtech.archunit.core.domain.JavaClass;
import com.tngtech.archunit.core.domain.JavaClasses;
import com.tngtech.archunit.core.importer.ClassFileImporter;
import com.tngtech.archunit.core.importer.ImportOption;

/**
 * The module boundaries of "Backend" in docs/architecture.md, checked on the compiled application.
 * A module is a package directly in {@code sunquizzed}, with its subpackages.
 */
class ModuleBoundariesTest {

	/**
	 * What modules offer each other; every module may use {@code error} as well. Add a type here only
	 * if it is meant as a module's public service, or is data that such a service takes or returns.
	 */
	private static final Set<String> PUBLISHED = Set.of(
			"sunquizzed.Secrets",
			"sunquizzed.account.AccountDeleted",
			"sunquizzed.account.AccountLoggedIn",
			"sunquizzed.account.AccessRule",
			"sunquizzed.account.Accounts",
			"sunquizzed.account.Invites",
			"sunquizzed.account.Registration",
			"sunquizzed.account.Users",
			"sunquizzed.flag.Flags",
			"sunquizzed.game.Nicknames",
			"sunquizzed.link.Metube",
			"sunquizzed.map.MapFiles",
			"sunquizzed.media.MediaHolders",
			"sunquizzed.media.MediaIntake",
			"sunquizzed.media.MediaLibrary",
			"sunquizzed.media.MediaLinks",
			"sunquizzed.media.MediaUsers",
			"sunquizzed.media.OwnedFiles",
			"sunquizzed.questiontype.Answer",
			"sunquizzed.questiontype.Asks",
			"sunquizzed.questiontype.Judging",
			"sunquizzed.questiontype.QuestionTypes",
			"sunquizzed.questiontype.Timing",
			"sunquizzed.questiontype.Tally",
			"sunquizzed.questiontype.Verdict",
			"sunquizzed.quiz.OwnedQuizzes",
			"sunquizzed.quiz.QuizCopies",
			"sunquizzed.quiz.QuizCopy",
			"sunquizzed.quiz.Which",
			"sunquizzed.result.FinishedGame",
			"sunquizzed.result.GameResults");

	/** The module that alone may name each table in SQL. */
	private static final Map<String, String> TABLE_OWNERS = Map.ofEntries(
			Map.entry("account", "account"),
			Map.entry("app_info", "info"),
			Map.entry("invite", "account"),
			Map.entry("keycloak_deletion", "account"),
			Map.entry("password_reset", "account"),
			Map.entry("link_fetch", "link"),
			Map.entry("metube", "link"),
			Map.entry("media", "media"),
			Map.entry("media_use", "media"),
			Map.entry("question_type", "questiontype"),
			Map.entry("registration", "account"),
			Map.entry("quiz", "quiz"),
			Map.entry("question", "quiz"),
			Map.entry("played_quiz", "result"),
			Map.entry("practice_best", "practice"),
			Map.entry("share", "share"),
			Map.entry("share_file", "share"),
			Map.entry("share_run", "share"),
			Map.entry("game", "result"),
			Map.entry("saved_game", "game"),
			Map.entry("game_result", "result"));

	/** A word that SQL puts before table names, and the names with their aliases, separated by commas. */
	private static final Pattern TABLES_IN_SQL = Pattern.compile(
			"\\b(?:from|join|into|update|truncate|table|lock)\\s+(?:only\\s+)?"
					+ "((?:[\\w.\"]+(?:\\s+(?:as\\s+)?\\w+)?\\s*,\\s*)*[\\w.\"]+)",
			Pattern.CASE_INSENSITIVE);

	private static final Pattern CREATED_TABLE = Pattern.compile(
			"\\bcreate\\s+table\\s+(?:if\\s+not\\s+exists\\s+)?([\\w.\"]+)", Pattern.CASE_INSENSITIVE);

	private static final JavaClasses APPLICATION = new ClassFileImporter()
			.withImportOption(ImportOption.Predefined.DO_NOT_INCLUDE_TESTS)
			.importPackages("sunquizzed");

	@Test
	void modulesUseOnlyWhatOthersPublish() {
		var violations = new TreeSet<String>();
		for (JavaClass origin : APPLICATION) {
			for (var dependency : origin.getDirectDependenciesFromSelf()) {
				JavaClass target = outermost(dependency.getTargetClass().getBaseComponentType());
				if (target.getName().startsWith("sunquizzed.")
						&& !module(target).equals(module(origin))
						&& !target.getPackageName().equals("sunquizzed.error")
						&& !PUBLISHED.contains(target.getName())) {
					violations.add(outermost(origin).getName() + " uses " + target.getName());
				}
			}
		}
		assertThat(violations)
				.as("Uses of another module's internals. Use its public service, or add the type to PUBLISHED")
				.isEmpty();
	}

	@Test
	void publishedTypesExist() {
		assertThat(PUBLISHED).allSatisfy(name -> assertThat(APPLICATION.contain(name)).as(name).isTrue());
	}

	@Test
	void onlyTheOwnerOfATableNamesItInSql() {
		var violations = new ArrayList<String>();
		var owned = new TreeSet<String>();
		for (JavaClass origin : APPLICATION) {
			for (String text : stringConstants(origin)) {
				for (String table : tablesNamedIn(text)) {
					String owner = TABLE_OWNERS.get(table);
					if (module(origin).equals(owner)) {
						owned.add(table);
					}
					else if (owner != null) {
						violations.add(origin.getName() + " names table " + table + " of module " + owner);
					}
				}
			}
		}
		assertThat(violations).as("SQL on another module's tables. Ask that module's public service").isEmpty();
		// Fails if the strings are no longer read, which would leave nothing to find.
		assertThat(owned).contains("account", "app_info", "question", "question_type", "quiz");
	}

	@Test
	void everyTableHasAnOwner() throws IOException {
		var created = new TreeSet<String>();
		for (var migration : new PathMatchingResourcePatternResolver()
				.getResources("classpath*:db/migration/*.sql")) {
			var matcher = CREATED_TABLE.matcher(migration.getContentAsString(StandardCharsets.UTF_8));
			while (matcher.find()) {
				created.add(tableName(matcher.group(1)));
			}
		}
		assertThat(TABLE_OWNERS.keySet())
				.as("Add each new table to TABLE_OWNERS with the module that owns it")
				.containsExactlyInAnyOrderElementsOf(created);
	}

	@Test
	void findsTheTablesThatSqlNames() {
		assertThat(tablesNamedIn("SELECT * FROM quiz LEFT JOIN question ON question.quiz_id = quiz.id"))
				.contains("quiz", "question");
		assertThat(tablesNamedIn("select 1 from app_info a, public.\"quiz\" as q, question"))
				.contains("app_info", "quiz", "question");
		assertThat(tablesNamedIn("INSERT INTO question_type (id) VALUES (?)")).contains("question_type");
		assertThat(tablesNamedIn("""
				UPDATE
					quiz SET title = ?""")).contains("quiz");
		assertThat(tablesNamedIn("DELETE FROM quiz WHERE id = ?")).contains("quiz");
		assertThat(tablesNamedIn("quiz_not_found")).isEmpty();
		assertThat(tablesNamedIn("/question/content")).isEmpty();
	}

	private static Set<String> tablesNamedIn(String text) {
		var tables = new TreeSet<String>();
		var matcher = TABLES_IN_SQL.matcher(text);
		while (matcher.find()) {
			for (String item : matcher.group(1).split(",")) {
				tables.add(tableName(item.strip().split("\\s+")[0]));
			}
		}
		return tables;
	}

	/** Without quotes and schema, in lower case. */
	private static String tableName(String written) {
		String name = written.replace("\"", "").toLowerCase(Locale.ROOT);
		return name.substring(name.lastIndexOf('.') + 1);
	}

	/** The strings in a class file, which include text blocks and inlined constants. */
	private static List<String> stringConstants(JavaClass type) {
		try (var in = type.getSource().orElseThrow().getUri().toURL().openStream()) {
			var strings = new ArrayList<String>();
			for (PoolEntry entry : ClassFile.of().parse(in.readAllBytes()).constantPool()) {
				if (entry instanceof StringEntry string) {
					strings.add(string.stringValue());
				}
			}
			return strings;
		}
		catch (IOException e) {
			throw new UncheckedIOException(e);
		}
	}

	private static String module(JavaClass type) {
		String[] parts = type.getPackageName().split("\\.");
		return parts.length > 1 ? parts[1] : "";
	}

	private static JavaClass outermost(JavaClass type) {
		return type.getEnclosingClass().map(ModuleBoundariesTest::outermost).orElse(type);
	}
}
