namespace ZipGrip.Api.Common;

/// <summary>
/// A vertical slice endpoint. Each feature registers its own route group and handlers.
/// </summary>
public interface IEndpoint
{
    void Map(IEndpointRouteBuilder app);
}
