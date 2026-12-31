package sunquizzed.questiontype;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.UUID;
import java.util.stream.Collectors;

import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import sunquizzed.account.Accounts;
import sunquizzed.error.ApiException;
import sunquizzed.error.ErrorCode;
import sunquizzed.error.FieldError;
import sunquizzed.error.TextChecks;
import sunquizzed.error.ValidationFailedException;

/**
 * The types that hosts make (ADR 0018). Every host sees all of them; only the maker changes or
 * deletes one. Nothing refers to a type, as a question holds its whole design, so a type is deleted
 * without a change to any question. A built-in type is only ever hidden.
 */
@Service
class HostTypes {

	static final int MAX_NAME_LENGTH = 60;
	/** The largest layout of a type, as large as the largest question. */
	static final int MAX_TYPE_BYTES = 128 * 1024;
	/** Types that one account may have, hidden ones too (ADR 0020). */
	static final int MAX_TYPES_PER_ACCOUNT = 50;

	private final QuestionTypes types;
	private final QuestionTypeRepository repository;
	private final Accounts accounts;
	private final Clock clock;

	HostTypes(QuestionTypes types, QuestionTypeRepository repository, Accounts accounts, Clock clock) {
		this.types = types;
		this.repository = repository;
		this.accounts = accounts;
		this.clock = clock;
	}

	List<ListedType> list(UUID account) {
		return repository.list(account);
	}

	/** @param created false if an equal type was there already */
	record Made(ListedType type, boolean created) {
	}

	/**
	 * Stores the type, unless an equal one exists. That one is then returned as it is, or, if it was
	 * hidden, shown again under the new name and maker.
	 *
	 * @throws ApiException {@code too_many_question_types} if this would give the account more
	 * than it may have
	 */
	@Transactional
	Made make(NewType request, UUID account) {
		var errors = new ArrayList<FieldError>();
		TextChecks.check(request.name(), "/name", MAX_NAME_LENGTH, errors);
		QuestionTypeRepository.Content content = contentOf(request, errors);
		ValidationFailedException.throwIfAny(errors);
		if (content.design().getBytes(StandardCharsets.UTF_8).length > MAX_TYPE_BYTES) {
			throw new ApiException(ErrorCode.QUESTION_TOO_LARGE);
		}
		accounts.hold(account);
		if (repository.countForUpdate(account) >= MAX_TYPES_PER_ACCOUNT) {
			// Nothing is added by a type that is there to use, or by showing one's own again.
			ListedType equal = repository.findEqualIfAny(content, account)
					.filter(type -> type.own() || !type.hidden())
					.orElseThrow(() -> new ApiException(ErrorCode.TOO_MANY_QUESTION_TYPES));
			if (!equal.hidden()) {
				return new Made(equal, false);
			}
		}
		UUID id = UUID.randomUUID();
		// The database decides between two that make the same type at once: the second waits for
		// the first, and then finds its type.
		if (repository.insert(id, request.name(), content, clock.instant().truncatedTo(ChronoUnit.MILLIS), account)) {
			return new Made(repository.find(id, account).orElseThrow(), true);
		}
		repository.showAgain(content, request.name(), account);
		return new Made(repository.findEqual(content, account), false);
	}

	/** What the request makes the type of, or null if it has faults. */
	private QuestionTypeRepository.Content contentOf(NewType request, List<FieldError> errors) {
		Asks.Layout layout = types.asks().layout(request.design(), errors);
		return layout == null ? null : new QuestionTypeRepository.Content(layout.design(), layout.key());
	}

	/** Every type with its maker, oldest first: for the administrator. */
	List<AdminType> listForAdmin() {
		return forAdmin(repository.listAll());
	}

	/**
	 * As {@link #change}, whoever made the type: for the administrator. A built-in type keeps its
	 * name, which the app translates.
	 */
	@Transactional
	AdminType changeAnyones(UUID id, TypeChange change) {
		var found = repository.findWithMaker(id)
				.orElseThrow(() -> new ApiException(ErrorCode.QUESTION_TYPE_NOT_FOUND));
		if (change.name() != null && found.builtIn()) {
			throw new ValidationFailedException(List.of(FieldError.invalid("/name")));
		}
		checkName(change);
		repository.changeAny(id, change.name(), change.hidden());
		// It may have been deleted meanwhile.
		var changed = repository.findWithMaker(id)
				.orElseThrow(() -> new ApiException(ErrorCode.QUESTION_TYPE_NOT_FOUND));
		return forAdmin(List.of(changed)).getFirst();
	}

	private List<AdminType> forAdmin(List<QuestionTypeRepository.Made> found) {
		var makers = accounts.userIds(found.stream()
				.map(QuestionTypeRepository.Made::owner)
				.filter(Objects::nonNull)
				.collect(Collectors.toSet()));
		return found.stream()
				.map(made -> new AdminType(made.type().id(), made.type().name(), made.hidden(), made.builtIn(),
						made.owner() == null ? null : makers.get(made.owner()), made.type().design()))
				.toList();
	}

	/** A change without a name must at least hide or show. */
	private static void checkName(TypeChange change) {
		if (change.name() != null || change.hidden() == null) {
			var errors = new ArrayList<FieldError>();
			TextChecks.check(change.name(), "/name", MAX_NAME_LENGTH, errors);
			ValidationFailedException.throwIfAny(errors);
		}
	}

	@Transactional
	ListedType change(UUID id, TypeChange change, UUID account) {
		checkName(change);
		accounts.hold(account);
		if (!repository.change(id, change.name(), change.hidden(), account)) {
			throw new ApiException(ErrorCode.QUESTION_TYPE_NOT_FOUND);
		}
		return repository.find(id, account).orElseThrow();
	}

	@Transactional
	void delete(UUID id, UUID account) {
		accounts.hold(account);
		if (!repository.delete(id, account)) {
			throw new ApiException(ErrorCode.QUESTION_TYPE_NOT_FOUND);
		}
	}

	/** For the administrator. One that is gone already counts as done. */
	@Transactional
	void deleteAnyones(UUID id) {
		if (repository.findWithMaker(id).filter(QuestionTypeRepository.Made::builtIn).isPresent()) {
			throw new ApiException(ErrorCode.QUESTION_TYPE_NOT_FOUND);
		}
		repository.deleteAny(id);
	}
}
