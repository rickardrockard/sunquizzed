package sunquizzed.share;

import java.util.Set;

import org.springframework.stereotype.Component;

import sunquizzed.media.MediaHolders;

/** A file that a share shows is not removed while the share is there. */
@Component
class ShareHolder implements MediaHolders {

	private final ShareRepository repository;

	ShareHolder(ShareRepository repository) {
		this.repository = repository;
	}

	@Override
	public Set<String> heldFiles() {
		return repository.files();
	}
}
